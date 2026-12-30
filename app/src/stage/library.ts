import type { Component } from "../connection/api.gen.ts";
import type { ComponentModule } from "./contract.ts";
import { describe } from "./dom.ts";
import type { MediaInfo } from "./protocol.ts";

/** The components a video can use, and where its files are. */
export class Library {
  #components = new Map<string, Component>();
  readonly #modules = new Map<string, Promise<ComponentModule>>();
  readonly #keys = new Map<string, string>();
  #files = "";
  #own = "";
  #code = "";
  #modified: Record<string, string> = {};
  #media: Record<string, MediaInfo> = {};

  update(
    components: Component[],
    files: string,
    code: string,
    modified: Record<string, string>,
    media: Record<string, MediaInfo> = {},
    own = `${files}/components`,
  ) {
    this.#components = new Map(components.map((each) => [each.ref, each]));
    this.#keys.clear();
    this.#files = files;
    this.#own = own;
    this.#code = code;
    this.#modified = modified;
    this.#media = media;
  }

  find(ref: string): Component | undefined {
    return this.#components.get(ref);
  }

  media(path: string): MediaInfo | undefined {
    return this.#media[path];
  }

  /** Why a component cannot be drawn, going by the library alone; null when it can. */
  problemWith(ref: string, kind: Component["kind"]): string | null {
    const component = this.find(ref);
    if (!component) {
      return `There is no component ${ref}. Put its folder back, or pick another in the library.`;
    }
    if (component.problem !== null) {
      return component.problem;
    }
    return component.kind === kind
      ? null
      : `${ref} is ${component.kind === "effect" ? "an" : "a"} ${component.kind}, and this needs ${kind === "effect" ? "an" : "a"} ${kind}. Pick another in the library.`;
  }

  /** What changes when a component has to be loaded again. */
  keyOf(ref: string): string {
    let key = this.#keys.get(ref);
    if (key === undefined) {
      const { runtime, entry, problem } = this.find(ref) ?? {};
      key = JSON.stringify([ref, runtime, entry, problem, this.#code]);
      this.#keys.set(ref, key);
    }
    return key;
  }

  /** What changes when a file of the video has to be read again. */
  assetKey(path: string): string {
    return `${path}\n${this.#modified[path] ?? ""}`;
  }

  /** Where a file of the video is read from. */
  asset(path: string): string {
    const url = `${this.#files}/${encoded(path)}`;
    const modified = this.#modified[path];
    return modified ? `${url}?v=${encodeURIComponent(modified)}` : url;
  }

  /** Where a part of the sound of a file of the video is read from, already played at `speed`. */
  sound(path: string, start: number, length: number, speed: number): string {
    const url = new URL(`../sound/${encoded(path)}`, `${this.#files}/`);
    url.searchParams.set("start", String(start));
    url.searchParams.set("length", String(length));
    if (speed !== 1) {
      url.searchParams.set("speed", String(speed));
    }
    url.searchParams.set("v", this.#modified[path] ?? "");
    return url.href;
  }

  /** Where a file in a component's own folder is read from. */
  file(ref: string, path: string): string {
    const [from, id] = ref.split("/");
    const folder =
      from === "local"
        ? `${this.#own}/${id}/`
        : new URL(`components/${from}/${id}/`, location.href).href;
    return `${folder}${encoded(path)}?v=${encodeURIComponent(this.#code)}`;
  }

  load(ref: string): Promise<ComponentModule> {
    const key = this.keyOf(ref);
    let loading = this.#modules.get(key);
    if (!loading) {
      loading = this.#import(ref);
      this.#modules.set(key, loading);
      // A file that could not be read may be there the next time.
      loading.catch(() => this.#modules.delete(key));
    }
    return loading;
  }

  async #import(ref: string): Promise<ComponentModule> {
    const entry = this.find(ref)?.entry ?? "index.js";
    let module: { default?: Partial<ComponentModule> };
    try {
      module = await import(/* @vite-ignore */ this.file(ref, entry));
    } catch (cause) {
      throw new Error(`${entry} could not be loaded: ${describe(cause)}`, {
        cause,
      });
    }
    if (this.find(ref)?.medium === "sound") {
      if (typeof module.default?.setup !== "function") {
        throw new Error(
          `${entry} has no setup function. Export an object with \`setup(ctx)\` as its default, which returns an \`input\` and an \`output\`.`,
        );
      }
    } else if (typeof module.default?.render !== "function") {
      throw new Error(
        `${entry} has no render function. Export an object with \`render(frame, state)\` as its default.`,
      );
    }
    return module.default as ComponentModule;
  }
}

function encoded(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}
