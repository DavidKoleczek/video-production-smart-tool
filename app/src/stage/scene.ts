import type { Layer, Picture, Row, Turn } from "../timeline/evaluate.ts";
import { layerElement, move, style } from "./dom.ts";
import { Effects } from "./effects.ts";
import type { Kit } from "./kit.ts";
import { LayerView } from "./layer.ts";
import type { Box } from "./protocol.ts";
import { seedOf } from "./random.ts";
import { Running } from "./running.ts";

// How many clips that are neither on screen nor near it a track keeps, for a person who goes back and forth.
const KEPT_LAYERS = 3;
// During active playback, keep fewer inactive clips and bound upcoming preloads so rapid cuts do not saturate decoders.
const PLAYING_KEPT_LAYERS = 1;
const PRELOAD_AHEAD = 2;

/** A transition at work on the layers of its two sides. */
class TurnView {
  readonly key: string;
  readonly from: LayerView | null;
  readonly to: LayerView | null;
  readonly running: Running;
  readonly #overlay = layerElement("over");

  constructor(
    kit: Kit,
    turn: Turn,
    key: string,
    parent: HTMLElement,
    from: LayerView | null,
    to: LayerView | null,
  ) {
    this.key = key;
    this.from = from;
    this.to = to;
    parent.append(this.#overlay);
    this.running = new Running(
      kit,
      turn.path,
      "transition",
      turn.transition,
      turn.t,
      seedOf(turn.path),
      {
        from: from?.side ?? null,
        to: to?.side ?? null,
        overlay: this.#overlay,
      },
    );
  }

  draw({ transition, t, progress }: Turn): Promise<unknown>[] {
    const { params, duration } = transition;
    const drawing = this.running.draw(params, t, t, duration);
    if (this.running.problem !== null) {
      // A plain cut, which is what is left of a transition that does not work.
      this.#reset();
      this.from?.show(progress < 0.5 || !this.to);
      this.to?.show(progress >= 0.5 || !this.from);
    }
    return drawing ? [drawing] : [];
  }

  dispose() {
    this.running.dispose();
    this.#overlay.remove();
    this.#reset();
  }

  #reset() {
    this.from?.side.removeAttribute("style");
    this.to?.side.removeAttribute("style");
  }
}

/** One visual track on the canvas. */
class RowView {
  readonly element = layerElement("track");
  readonly #kit: Kit;
  readonly #inner = layerElement("track");
  readonly #effects: Effects;
  // The one shown last is last, so those let go of first are the ones not seen for longest.
  readonly #layers = new Map<string, LayerView>();
  #turn: TurnView | null = null;

  constructor(kit: Kit, path: string) {
    this.#kit = kit;
    this.#effects = new Effects(kit, path, this.element, this.#inner);
  }

  prepare(row: Row, time: number, plays: boolean): Promise<unknown>[] {
    const waiting = row.layers.flatMap((layer) => {
      const view = this.#viewOf(layer);
      this.#layers.delete(layer.path);
      this.#layers.set(layer.path, view);
      return view.prepare(layer, plays);
    });
    waiting.push(...this.#effects.prepare(row.track.effects, time));
    const turning = this.#prepareTurn(row.turn);
    return turning ? [...waiting, turning] : waiting;
  }

  isLoaded(row: Row): boolean {
    return (
      row.layers.every((layer) =>
        this.#layers.get(layer.path)?.isLoaded(layer),
      ) &&
      this.#effects.isLoaded &&
      (row.turn === null || !!this.#turn?.running.isLoaded)
    );
  }

  /** Draws the track; until all of it is loaded, it stays on its last picture, and null is what this returns. */
  draw(
    row: Row,
    { time, length }: Picture,
    rate: number,
    late: number,
  ): Promise<unknown>[] | null {
    if (!this.isLoaded(row)) {
      this.rest();
      return null;
    }
    if (row.turn === null && this.#turn) {
      this.#turn.dispose();
      this.#turn = null;
    }
    const shown = new Set(row.layers.map(({ path }) => path));
    for (const [path, view] of this.#layers) {
      view.show(shown.has(path));
      if (!shown.has(path)) {
        view.rest();
      }
    }
    const drawing = row.layers.flatMap((layer) => {
      const view = this.#layers.get(layer.path)!;
      view.side.classList.toggle("over", layer.path === row.turn?.to);
      return view.draw(layer, rate, late);
    });
    if (row.turn && this.#turn) {
      drawing.push(...this.#turn.draw(row.turn));
    }
    drawing.push(...this.#effects.draw(row.track.effects, time, length, null));
    const blend = row.layers.at(-1)?.clip.layout.blend ?? "normal";
    style(this.element, "mix-blend-mode", blend);
    return drawing;
  }

  /** Lets go of what is far from the playhead, and gets what comes up `toward` it ready. */
  tidy(row: Row, { sequence, time }: Picture, toward: number) {
    const upcoming =
      toward === 0
        ? []
        : row.near
            .filter((layer) => Math.sign(layer.clip.start - time) === toward)
            .sort(
              (a, b) =>
                Math.abs(a.clip.start - time) - Math.abs(b.clip.start - time),
            )
            .slice(0, PRELOAD_AHEAD);
    const keepLayers = this.#kit.playing && toward !== 0 ? upcoming : row.near;
    const near = new Set(
      [...row.layers, ...keepLayers].map(({ path }) => path),
    );
    const limit = this.#kit.playing ? PLAYING_KEPT_LAYERS : KEPT_LAYERS;
    const spare = [...this.#layers.keys()].filter((path) => !near.has(path));
    const { clips } = this.#kit.document.sequences[sequence];
    for (const [index, path] of spare.entries()) {
      const clip = clips[path.slice(path.lastIndexOf("/") + 1)];
      // What is wrong with one is told for as long as it is kept, though it is nowhere on screen.
      const isUseless =
        clip?.track !== row.track.id || this.#kit.problems.has(path);
      if (isUseless || index < spare.length - limit) {
        this.#layers.get(path)!.dispose();
        this.#layers.delete(path);
      }
    }
    for (const layer of upcoming) {
      for (const waiting of this.#viewOf(layer).prepare(layer)) {
        waiting.catch(() => {});
      }
    }
  }

  boxes(row: Row, stage: HTMLElement): { clip: string; box: Box }[] {
    return row.layers.flatMap((layer) => {
      const view = this.#layers.get(layer.path);
      return view ? { clip: layer.id, box: view.box(layer, stage) } : [];
    });
  }

  rest() {
    for (const view of this.#layers.values()) {
      view.rest();
    }
  }

  dispose() {
    this.#turn?.dispose();
    for (const view of this.#layers.values()) {
      view.dispose();
    }
    this.#effects.dispose();
    this.element.remove();
  }

  #viewOf(layer: Layer): LayerView {
    let view = this.#layers.get(layer.path);
    if (!view) {
      view = new LayerView(this.#kit, layer.path);
      this.#inner.append(view.side);
      this.#layers.set(layer.path, view);
    }
    return view;
  }

  #prepareTurn(turn: Turn | null): Promise<unknown> | null {
    if (turn === null) {
      return null;
    }
    const from = turn.from ? this.#layers.get(turn.from)! : null;
    const to = turn.to ? this.#layers.get(turn.to)! : null;
    const component = this.#kit.library.keyOf(turn.transition.component);
    const key = `${turn.path}\n${component}`;
    if (
      this.#turn?.key !== key ||
      this.#turn.from !== from ||
      this.#turn.to !== to
    ) {
      this.#turn?.dispose();
      this.#turn = new TurnView(this.#kit, turn, key, this.#inner, from, to);
    }
    const { running } = this.#turn;
    return running.isLoaded ? null : running.ready;
  }
}

/** A sequence on the canvas: a view for each track, from the bottom to the top. */
export class Scene {
  readonly #kit: Kit;
  readonly #element: HTMLElement;
  readonly #rows = new Map<string, RowView>();

  constructor(kit: Kit, element: HTMLElement) {
    this.#kit = kit;
    this.#element = element;
  }

  /**
   * Gets a moment ready to draw, to the exact frame unless it `plays`, without changing what is shown. Returns what to
   * wait for.
   */
  prepare(picture: Picture, plays = false): Promise<unknown>[] {
    return picture.rows.flatMap((row) => {
      let view = this.#rows.get(row.path);
      if (!view) {
        view = new RowView(this.#kit, row.path);
        move(this.#element, view.element);
        this.#rows.set(row.path, view);
      }
      return view.prepare(row, picture.time, plays);
    });
  }

  isLoaded(picture: Picture): boolean {
    return picture.rows.every((row) => this.#rows.get(row.path)?.isLoaded(row));
  }

  /** Draws a moment that was prepared. Tracks that are not loaded stay on their last picture, and it is not `whole`. */
  draw(
    picture: Picture,
    rate: number,
    late: number,
  ): { isWhole: boolean; drawing: Promise<unknown>[] } {
    const shown = new Set(picture.rows.map(({ path }) => path));
    for (const [path, view] of this.#rows) {
      if (!shown.has(path)) {
        view.dispose();
        this.#rows.delete(path);
      }
    }
    const drawn = picture.rows.map((row, index) => {
      const view = this.#rows.get(row.path)!;
      style(view.element, "z-index", String(index));
      return view.draw(row, picture, rate, late);
    });
    return {
      isWhole: !drawn.includes(null),
      drawing: drawn.flatMap((each) => each ?? []),
    };
  }

  tidy(picture: Picture, toward: number) {
    for (const row of picture.rows) {
      this.#rows.get(row.path)?.tidy(row, picture, toward);
    }
  }

  /** Where each clip on screen is, from the bottom to the top. */
  boxes(picture: Picture): { clip: string; box: Box }[] {
    return picture.rows.flatMap(
      (row) => this.#rows.get(row.path)?.boxes(row, this.#element) ?? [],
    );
  }

  rest() {
    for (const view of this.#rows.values()) {
      view.rest();
    }
  }

  dispose() {
    for (const view of this.#rows.values()) {
      view.dispose();
    }
    this.#rows.clear();
  }
}
