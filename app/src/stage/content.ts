import { fileKind, within, type Layer } from "../timeline/evaluate.ts";
import { frameLength } from "../timeline/time.ts";
import type { Rect } from "./contract.ts";
import { describe, layerElement, style } from "./dom.ts";
import { framesOf, type FrameSource } from "./frames.ts";
import { fitted, whole } from "./geometry.ts";
import type { Kit } from "./kit.ts";
import { Running } from "./running.ts";
import { Scene } from "./scene.ts";

/** What a clip shows, before its crop, effects, and layout. */
export interface Content {
  readonly element: HTMLElement;
  /** Whether it has something to show: its picture, or why there is none. */
  isLoaded(layer: Layer): boolean;
  /**
   * Gets a moment ready, and returns what to wait for. It is ready to the exact frame unless it `plays`, when it goes
   * on by itself from about there.
   */
  prepare(layer: Layer, plays: boolean): Promise<unknown>[];
  /**
   * Shows a moment that is ready, or while it plays as much of it as is. `late` is how many seconds past the start of
   * its frame it is, for what plays on by itself. Returns what is still being drawn.
   */
  draw(layer: Layer, rate: number, late: number): Promise<unknown>[];
  /** Stops what plays on by itself. */
  rest(): void;
  /** Where its picture is on the canvas; null when it has no edges of its own. */
  box(layer: Layer): Rect | null;
  /** The element that holds what it draws, when it knows that. */
  bounds(): Element | null;
  dispose(): void;
}

/** A flat field in place of what cannot be drawn, with what it is and why. */
function placeholder(kit: Kit, name: string, reason: string): HTMLElement {
  const element = layerElement("placeholder");
  const { width, height } = kit.document.canvas;
  element.style.setProperty("--size", `${Math.min(width, height) / 24}px`);
  const why = document.createElement("small");
  why.textContent = reason;
  element.append(name, why);
  return element;
}

/** Stands in for an element for as long as something is wrong with it. */
class StandIn {
  readonly #kit: Kit;
  readonly #name: string;
  readonly #for: HTMLElement;
  #reason: string | null = null;
  #shown: HTMLElement | null = null;

  constructor(kit: Kit, name: string, element: HTMLElement) {
    this.#kit = kit;
    this.#name = name;
    this.#for = element;
  }

  show(reason: string | null) {
    if (reason === this.#reason) {
      return;
    }
    this.#reason = reason;
    this.#shown?.remove();
    this.#shown = null;
    this.#for.classList.toggle("gone", reason !== null);
    if (reason !== null) {
      this.#shown = placeholder(this.#kit, this.#name, reason);
      this.#for.after(this.#shown);
    }
  }
}

/** Footage, or a picture. */
class MediaContent implements Content {
  readonly element = layerElement();
  readonly #kit: Kit;
  readonly #path: string;
  readonly #frames: FrameSource;
  readonly #standIn: StandIn;
  readonly #loading: Promise<void>;
  #isLoaded = false;
  #problem: string | null = null;
  #pendingLayer: Layer | null = null;
  #seekingLoaded: Promise<void> | null = null;

  constructor(kit: Kit, layer: Layer, asset: string, kind: "video" | "image") {
    this.#kit = kit;
    this.#path = layer.path;
    const url = kit.library.asset(asset);
    const frame = frameLength(kit.document.fps);
    this.#frames =
      kind === "video" && kit.videoFrames
        ? kit.videoFrames(url, asset.slice(asset.lastIndexOf("/") + 1), frame)
        : framesOf(kit.videos, asset, url, kind, frame);
    const { element } = this.#frames;
    element.classList.add("media");
    this.element.append(element);
    this.#standIn = new StandIn(
      kit,
      asset.slice(asset.lastIndexOf("/") + 1),
      element,
    );
    this.#loading = this.#frames.load().then(
      () => {
        this.#isLoaded = true;
      },
      (cause: unknown) => {
        this.#problem = describe(cause);
        this.#isLoaded = true;
        kit.problems.set(this.#path, this.#problem);
      },
    );
  }

  isLoaded(): boolean {
    return this.#isLoaded;
  }

  prepare(layer: Layer, plays: boolean) {
    if (plays || (this.#isLoaded && this.#problem !== null)) {
      return this.#isLoaded ? [] : [this.#loading];
    }
    if (this.#isLoaded) {
      return [this.#frames.seek(this.#at(layer, 0).time)];
    }
    // Evaluate `#at` after `#loading` resolves, when `#frames.length` is known, so `within()` does not clamp to 0.
    this.#pendingLayer = layer;
    this.#seekingLoaded ??= this.#loading.then(() => {
      this.#seekingLoaded = null;
      const wanted = this.#pendingLayer;
      this.#pendingLayer = null;
      if (this.#problem === null && wanted !== null) {
        return this.#frames.seek(this.#at(wanted, 0).time);
      }
      return undefined;
    });
    return [this.#seekingLoaded];
  }

  draw(layer: Layer, rate: number, late: number) {
    this.#standIn.show(this.#problem);
    if (this.#problem !== null || !this.#isLoaded) {
      return [];
    }
    const { fit } = layer.clip.layout;
    const { canvas } = this.#kit.document;
    const { element, size } = this.#frames;
    const rect = fitted(size ?? canvas, canvas, fit);
    style(element, "left", `${rect.x}px`);
    style(element, "top", `${rect.y}px`);
    style(element, "width", `${rect.width}px`);
    style(element, "height", `${rect.height}px`);
    style(element, "object-fit", fit === "cover" ? "cover" : "fill");
    if (rate !== 0) {
      this.#pendingLayer = null;
      const { time, speed } = this.#at(layer, late);
      this.#frames.follow(time, rate * speed);
      return [];
    }
    return this.#frames.present ? [this.#frames.present()] : [];
  }

  rest() {
    this.#frames.rest();
  }

  box(layer: Layer): Rect {
    const { canvas } = this.#kit.document;
    return this.#problem === null
      ? fitted(this.#frames.size ?? canvas, canvas, layer.clip.layout.fit)
      : whole(canvas);
  }

  bounds() {
    return null;
  }

  dispose() {
    this.#kit.problems.clear(this.#path);
    this.#frames.release();
  }

  /** Where in the file a moment is, and how fast the file goes on from there: 0 where it is held. */
  #at({ at, clip }: Layer, late: number): { time: number; speed: number } {
    const { length, loops } = this.#frames;
    const { content } = clip;
    if (length === null || content.type !== "media") {
      return { time: 0, speed: 0 };
    }
    const loop = content.loop || loops;
    if (content.step !== null) {
      return { time: within(at, length, loop), speed: 0 };
    }
    const time = at + late * content.speed;
    const moves = loop || (time >= 0 && time < length);
    return {
      time: within(time, length, loop),
      speed: moves ? content.speed : 0,
    };
  }
}

const ROOT_STYLES = `
  :host { all: initial; text-rendering: geometricPrecision }
  #root {
    position: absolute;
    inset: 0;
    color: #ffffff;
    font-family: "Geist Variable", system-ui, sans-serif;
  }
`;

/** What a component makes. */
class GeneratedContent implements Content {
  readonly element = layerElement();
  readonly #running: Running;
  readonly #standIn: StandIn;

  constructor(kit: Kit, layer: Layer) {
    const { content, name } = layer.clip;
    if (content.type !== "generated") {
      throw new TypeError(`${layer.path} is not generated.`);
    }
    const { component, seed } = content;
    // In a shadow root, so what a component styles and the ids it gives stay its own.
    const host = layerElement();
    const shadow = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(ROOT_STYLES);
    shadow.adoptedStyleSheets = [sheet];
    const root = document.createElement("div");
    root.id = "root";
    shadow.append(root);
    this.element.append(host);
    const title = name ?? kit.library.find(component)?.title ?? component;
    this.#standIn = new StandIn(kit, title, host);
    this.#running = new Running(
      kit,
      layer.path,
      "generator",
      content,
      layer.held,
      seed,
      { root },
    );
  }

  isLoaded(): boolean {
    return this.#running.isLoaded;
  }

  prepare() {
    return this.#running.isLoaded ? [] : [this.#running.ready];
  }

  draw({ clip, held, at, length }: Layer) {
    if (clip.content.type !== "generated") {
      return [];
    }
    const drawn = this.#running.draw(clip.content.params, held, at, length);
    this.#standIn.show(this.#running.problem);
    return drawn
      ? [drawn.then(() => this.#standIn.show(this.#running.problem))]
      : [];
  }

  rest() {}

  box() {
    return null;
  }

  bounds(): Element | null {
    return this.#running.bounds();
  }

  dispose() {
    this.#running.dispose();
  }
}

/** Another sequence, played as a clip of this one. */
class SequenceContent implements Content {
  readonly element = layerElement("nested");
  readonly #kit: Kit;
  readonly #scene: Scene;

  constructor(kit: Kit) {
    this.#kit = kit;
    this.#scene = new Scene(kit, this.element);
  }

  isLoaded({ nested }: Layer): boolean {
    return nested === null || this.#scene.isLoaded(nested);
  }

  prepare({ nested }: Layer, plays: boolean) {
    return nested === null ? [] : this.#scene.prepare(nested, plays);
  }

  draw({ nested }: Layer, rate: number, late: number) {
    if (nested === null) {
      return [];
    }
    const { drawing } = this.#scene.draw(nested, rate, late);
    this.#scene.tidy(nested, Math.sign(rate));
    return drawing;
  }

  rest() {
    this.#scene.rest();
  }

  box(): Rect {
    return whole(this.#kit.document.canvas);
  }

  bounds() {
    return null;
  }

  dispose() {
    this.#scene.dispose();
  }
}

/** Nothing to see: only sound on a visual track, or something that cannot be shown. */
class NoContent implements Content {
  readonly element = layerElement();
  readonly #kit: Kit;
  readonly #path: string;

  constructor(kit: Kit, layer: Layer, problem: string | null) {
    this.#kit = kit;
    this.#path = layer.path;
    if (problem !== null) {
      kit.problems.set(layer.path, problem);
      const name = layer.clip.name ?? layer.id;
      this.element.append(placeholder(kit, name, problem));
    }
  }

  isLoaded() {
    return true;
  }

  prepare() {
    return [];
  }

  draw() {
    return [];
  }

  rest() {}

  box() {
    return null;
  }

  bounds() {
    return null;
  }

  dispose() {
    this.#kit.problems.clear(this.#path);
  }
}

/** What a clip's content has to be made anew for. Everything else about it is only drawn again. */
export function contentKey(kit: Kit, { clip, nested }: Layer): string {
  const { content } = clip;
  if (content.type === "generated") {
    return `${kit.library.keyOf(content.component)}\n${content.seed}`;
  }
  if (content.type === "sequence") {
    const isThere = content.sequence in kit.document.sequences;
    return `${content.sequence}\n${isThere}\n${nested === null}`;
  }
  return kit.library.assetKey(content.asset);
}

export function contentOf(kit: Kit, layer: Layer): Content {
  const { content } = layer.clip;
  if (content.type === "generated") {
    return new GeneratedContent(kit, layer);
  }
  if (content.type === "sequence") {
    if (!(content.sequence in kit.document.sequences)) {
      return new NoContent(
        kit,
        layer,
        `There is no sequence ${content.sequence}. Make one of that name, or delete this clip.`,
      );
    }
    return layer.nested === null
      ? new NoContent(
          kit,
          layer,
          `The sequence ${content.sequence} plays inside itself. Take it out of one of them.`,
        )
      : new SequenceContent(kit);
  }
  const kind = fileKind(content.asset);
  return kind === "video" || kind === "image"
    ? new MediaContent(kit, layer, content.asset, kind)
    : new NoContent(
        kit,
        layer,
        kind === "audio"
          ? null
          : `${content.asset} is not a video or a picture. Choose another file for this clip.`,
      );
}
