import type { AppliedEffect } from "../connection/api.gen.ts";
import type { Rect } from "./contract.ts";
import { layerElement, move } from "./dom.ts";
import type { Kit } from "./kit.ts";
import { seedOf } from "./random.ts";
import { Running } from "./running.ts";

type Wrap = {
  key: string;
  /** What is around everything the effect applies to, and its overlay. */
  root: HTMLElement;
  element: HTMLElement;
  running: Running;
};

/** The effects on a clip or a track, each around the one applied before it, with the picture inside them all. */
export class Effects {
  readonly #kit: Kit;
  readonly #path: string;
  readonly #parent: HTMLElement;
  readonly #inner: HTMLElement;
  #wraps = new Map<string, Wrap>();

  constructor(kit: Kit, path: string, parent: HTMLElement, inner: HTMLElement) {
    this.#kit = kit;
    this.#path = path;
    this.#parent = parent;
    this.#inner = inner;
    parent.append(inner);
  }

  get isLoaded(): boolean {
    for (const { running } of this.#wraps.values()) {
      if (!running.isLoaded) {
        return false;
      }
    }
    return true;
  }

  /** Has the elements match the effects, and returns what to wait for before they can draw. */
  prepare(effects: AppliedEffect[], t: number): Promise<void>[] {
    if (effects.length === 0 && this.#wraps.size === 0) {
      return [];
    }
    const applied = effects.filter(
      ({ enabled, component }) =>
        enabled && this.#kit.library.find(component)?.medium !== "sound",
    );
    if (applied.length === 0 && this.#wraps.size === 0) {
      return [];
    }
    if (this.#matches(applied)) {
      return this.#waiting();
    }
    const before = this.#wraps;
    this.#wraps = new Map();
    let child = this.#inner;
    for (const effect of applied) {
      const key = this.#kit.library.keyOf(effect.component);
      let wrap = before.get(effect.id);
      if (wrap?.key === key) {
        before.delete(effect.id);
      } else {
        wrap = this.#wrap(effect, key, t);
      }
      this.#wraps.set(effect.id, wrap);
      move(wrap.element, child);
      child = wrap.root;
    }
    move(this.#parent, child);
    for (const { root, running } of before.values()) {
      running.dispose();
      root.remove();
    }
    return this.#waiting();
  }

  #matches(applied: AppliedEffect[]): boolean {
    if (applied.length !== this.#wraps.size) {
      return false;
    }
    let index = 0;
    for (const [id, wrap] of this.#wraps) {
      const effect = applied[index];
      if (
        effect.id !== id ||
        this.#kit.library.keyOf(effect.component) !== wrap.key
      ) {
        return false;
      }
      index += 1;
    }
    return true;
  }

  #waiting(): Promise<void>[] {
    const waiting: Promise<void>[] = [];
    for (const { running } of this.#wraps.values()) {
      if (!running.isLoaded) {
        waiting.push(running.ready);
      }
    }
    return waiting;
  }

  draw(
    effects: AppliedEffect[],
    t: number,
    duration: number,
    box: Rect | null,
  ): Promise<void>[] {
    return effects.flatMap(({ id, params, source_in, length }) => {
      const running = this.#wraps.get(id)?.running;
      // Its keys go by the clip's clock, and it by its own.
      return (
        running?.draw(params, t, source_in + t, length ?? duration, box) ?? []
      );
    });
  }

  dispose() {
    for (const { running } of this.#wraps.values()) {
      running.dispose();
    }
  }

  #wrap(effect: AppliedEffect, key: string, t: number): Wrap {
    const root = layerElement();
    const element = layerElement();
    const overlay = layerElement();
    root.append(element, overlay);
    // In the page before anything moves into it, which is what lets a video move without stopping.
    this.#parent.append(root);
    const path = `${this.#path}/fx:${effect.id}`;
    const seed = seedOf(path);
    const place = { element, overlay };
    const running = new Running(
      this.#kit,
      path,
      "effect",
      effect,
      t,
      seed,
      place,
    );
    return { key, root, element, running };
  }
}
