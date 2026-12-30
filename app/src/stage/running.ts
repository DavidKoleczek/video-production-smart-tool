import type { Component, JsonValue } from "../connection/api.gen.ts";
import { paramsAt, type Value } from "../timeline/animate.ts";
import type { ComponentModule, Context, Rect } from "./contract.ts";
import { describe } from "./dom.ts";
import { frameOf, type Kit } from "./kit.ts";
import { pageModule } from "./page.ts";
import { seeded } from "./random.ts";

/** What a component is given to draw in, which differs by its kind. */
type Place = Pick<Context, "root" | "element" | "overlay" | "from" | "to">;

/** What to draw a component from: the part of the document that names it. */
type Used = { component: string; params: Record<string, Value> };

/** A component at work: set up once, then told each moment to draw. Whatever it throws ends here. */
export class Running {
  /** Resolves once it can draw, or never will. */
  readonly ready: Promise<void>;
  /** Why it cannot draw; null while it can. */
  problem: string | null = null;
  readonly #kit: Kit;
  readonly #path: string;
  readonly #ref: string;
  #module: ComponentModule | null = null;
  #state: unknown;
  #isSetUp = false;
  #isGone = false;

  /** `clock` is what its parameters go by: seconds from the start of its clip or transition. */
  constructor(
    kit: Kit,
    path: string,
    kind: Component["kind"],
    { component, params }: Used,
    clock: number,
    seed: number,
    place: Place,
  ) {
    this.#kit = kit;
    this.#path = path;
    this.#ref = component;
    this.ready = this.#start(
      kind,
      this.#paramsAt(params, clock),
      seed,
      place,
    ).catch((cause: unknown) => this.#fail(describe(cause)));
  }

  /** Whether it is done setting up, well or not. */
  get isLoaded(): boolean {
    return this.#isSetUp || this.problem !== null;
  }

  /** Draws a moment. When that takes a while, what it returns resolves once it is all on screen. */
  draw(
    params: Record<string, Value>,
    clock: number,
    t: number,
    duration: number,
    box?: Rect | null,
  ): Promise<void> | null {
    if (!this.#isSetUp) {
      return null;
    }
    const values = this.#paramsAt(params, clock);
    const frame = frameOf(this.#kit, t, duration, values, box);
    try {
      const drawn = this.#module!.render!(frame, this.#state);
      if (drawn instanceof Promise) {
        return drawn.then(
          () => this.#succeed(),
          (cause: unknown) => this.#fail(describe(cause)),
        );
      }
      this.#succeed();
    } catch (cause) {
      // Tried again at the next frame, since what it cannot draw may be one value of a parameter.
      this.#fail(describe(cause));
    }
    return null;
  }

  /** The element it says holds what it draws. */
  bounds(): Element | null {
    if (!this.#isSetUp || this.problem !== null) {
      return null;
    }
    try {
      return this.#module!.bounds?.(this.#state) ?? null;
    } catch {
      return null;
    }
  }

  dispose() {
    this.#isGone = true;
    this.#kit.problems.clear(this.#path);
    if (this.#isSetUp) {
      this.#letGo();
    }
  }

  async #start(
    kind: Component["kind"],
    params: Record<string, JsonValue>,
    seed: number,
    place: Place,
  ): Promise<void> {
    const { document, library } = this.#kit;
    const known = library.problemWith(this.#ref, kind);
    if (known !== null) {
      throw new Error(known);
    }
    const { runtime, entry } = library.find(this.#ref)!;
    this.#module =
      runtime === "page" ? pageModule(entry) : await library.load(this.#ref);
    if (this.#isGone) {
      return;
    }
    const { width, height } = document.canvas;
    this.#state = await this.#module.setup?.({
      width,
      height,
      fps: document.fps,
      seed,
      random: seeded(seed),
      params,
      asset: (path) => library.asset(path),
      component: (path) => library.file(this.#ref, path),
      ...place,
    });
    if (this.#isGone) {
      this.#letGo();
    } else {
      this.#isSetUp = true;
    }
  }

  #paramsAt(
    params: Record<string, Value>,
    clock: number,
  ): Record<string, JsonValue> {
    const declared = this.#kit.library.find(this.#ref)?.params ?? [];
    return paramsAt(declared, params, clock);
  }

  #letGo() {
    this.#isSetUp = false;
    try {
      this.#module!.dispose?.(this.#state);
    } catch (cause) {
      console.error(cause);
    }
  }

  #succeed() {
    if (this.problem !== null && !this.#isGone) {
      this.problem = null;
      this.#kit.problems.clear(this.#path);
    }
  }

  #fail(message: string) {
    if (!this.#isGone) {
      this.problem = message;
      this.#kit.problems.set(this.#path, message);
    }
  }
}
