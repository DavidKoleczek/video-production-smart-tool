import type { Layer } from "../timeline/evaluate.ts";
import { contentKey, contentOf, type Content } from "./content.ts";
import type { Rect } from "./contract.ts";
import { layerElement, style } from "./dom.ts";
import { Effects } from "./effects.ts";
import { cropped, placed, placementAt, whole } from "./geometry.ts";
import type { Kit } from "./kit.ts";
import type { Box } from "./protocol.ts";

type Made = { key: string; content: Content };

/** One clip on the canvas: from outside in, its side of a transition, its layout, effects, crop, and content. */
export class LayerView {
  /** What a transition moves. Its styles are the transition's alone; what the stage says of it is in its classes. */
  readonly side = layerElement("hidden");
  readonly #kit: Kit;
  readonly #layout = layerElement();
  readonly #crop = layerElement();
  readonly #effects: Effects;
  #made: Made | null = null;
  /** What takes the place of `#made` once it is loaded, which is shown until then. */
  #next: Made | null = null;

  constructor(kit: Kit, path: string) {
    this.#kit = kit;
    this.#effects = new Effects(kit, path, this.#layout, this.#crop);
    this.side.append(this.#layout);
  }

  /** Gets a moment ready to draw, to the exact frame unless it `plays`, and returns what to wait for. */
  prepare(layer: Layer, plays = false): Promise<unknown>[] {
    const key = contentKey(this.#kit, layer);
    if (key === this.#made?.key) {
      this.#drop(this.#next);
      this.#next = null;
    } else if (key !== this.#next?.key) {
      this.#drop(this.#next);
      const content = contentOf(this.#kit, layer);
      content.element.classList.toggle("hidden", this.#made !== null);
      this.#crop.append(content.element);
      this.#next = { key, content };
    }
    return [
      ...this.#effects.prepare(layer.clip.effects, layer.t),
      ...(this.#next ?? this.#made!).content.prepare(layer, plays),
    ];
  }

  isLoaded(layer: Layer): boolean {
    const made = this.#next ?? this.#made;
    return (
      made !== null && made.content.isLoaded(layer) && this.#effects.isLoaded
    );
  }

  draw(layer: Layer, rate: number, late: number): Promise<unknown>[] {
    if (this.#next) {
      this.#drop(this.#made);
      this.#made = this.#next;
      this.#next = null;
      this.#made.content.element.classList.remove("hidden");
    }
    const { content } = this.#made!;
    const { clip, t } = layer;
    const { canvas } = this.#kit.document;
    const { x, y, scale, rotation, opacity } = placementAt(clip, t, canvas);
    const across = x - canvas.width / 2;
    const down = y - canvas.height / 2;
    style(
      this.#layout,
      "transform",
      across === 0 && down === 0 && scale === 1 && rotation === 0
        ? "none"
        : `translate(${across}px, ${down}px) rotate(${rotation}deg) scale(${scale})`,
    );
    style(this.#layout, "opacity", String(opacity));
    const drawing = content.draw(layer, rate, late);
    // Once drawn, when a picture's size is known.
    const edges = content.box(layer);
    const isCropped = clip.layout.crop.some((cut) => cut > 0);
    const box = cropped(edges ?? whole(canvas), clip.layout.crop);
    style(
      this.#crop,
      "clip-path",
      isCropped
        ? `inset(${box.y}px ${canvas.width - box.x - box.width}px ${canvas.height - box.y - box.height}px ${box.x}px)`
        : "none",
    );
    return [
      ...drawing,
      ...this.#effects.draw(
        clip.effects,
        t,
        clip.duration,
        edges || isCropped ? box : null,
      ),
    ];
  }

  show(isShown: boolean) {
    this.side.classList.toggle("hidden", !isShown);
  }

  /** Stops what plays on by itself. */
  rest() {
    this.#made?.content.rest();
  }

  /** Where it is on the canvas, as it was last drawn. */
  box(layer: Layer, stage: HTMLElement): Box {
    const { canvas } = this.#kit.document;
    const { layout } = layer.clip;
    const edges = this.#made?.content.box(layer);
    const rect = edges
      ? cropped(edges, layout.crop)
      : overlap(this.#drawn(), cropped(whole(canvas), layout.crop));
    const box = placed(rect, placementAt(layer.clip, layer.t, canvas), canvas);
    if (!this.side.hasAttribute("style")) {
      return box;
    }
    // A transition has it, and may have moved it.
    const side = this.side.getBoundingClientRect();
    const all = stage.getBoundingClientRect();
    const scale = canvas.width / all.width;
    const grown = side.width / all.width;
    return {
      x: (side.x - all.x) * scale + box.x * grown,
      y: (side.y - all.y) * scale + box.y * grown,
      width: box.width * grown,
      height: box.height * grown,
      rotation: box.rotation,
    };
  }

  dispose() {
    this.#drop(this.#made);
    this.#drop(this.#next);
    this.#effects.dispose();
    this.side.remove();
  }

  /** What its component says it draws on, as it lies before the clip's layout; all of the canvas when it does not. */
  #drawn(): Rect {
    const all = whole(this.#kit.document.canvas);
    const element = this.#made?.content.bounds();
    if (!element) {
      return all;
    }
    // Measured without the layout, whose rotation would make it larger than it is.
    const { transform } = this.#layout.style;
    this.#layout.style.transform = "none";
    const outer = this.#layout.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    this.#layout.style.transform = transform;
    const scale = all.width / outer.width;
    return inner.width > 0 && inner.height > 0
      ? {
          x: (inner.x - outer.x) * scale,
          y: (inner.y - outer.y) * scale,
          width: inner.width * scale,
          height: inner.height * scale,
        }
      : all;
  }

  #drop(made: Made | null) {
    made?.content.dispose();
    made?.content.element.remove();
  }
}

function overlap(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
