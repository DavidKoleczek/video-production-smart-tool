import type { StageProblem } from "./protocol.ts";

/** What cannot be drawn now, by the path of what it is wrong with. */
export class Problems {
  readonly #found = new Map<string, string>();
  readonly #tell: (problems: StageProblem[]) => void;
  #told = "[]";
  #dirty = false;

  constructor(tell: (problems: StageProblem[]) => void) {
    this.#tell = tell;
  }

  set(path: string, message: string) {
    if (this.#found.get(path) !== message) {
      this.#found.set(path, message);
      this.#dirty = true;
    }
  }

  clear(path: string) {
    if (this.#found.delete(path)) {
      this.#dirty = true;
    }
  }

  /** Whether something is wrong with what is at `path`, or in it. */
  has(path: string): boolean {
    if (this.#found.size === 0) {
      return false;
    }
    for (const each of this.#found.keys()) {
      if (each === path || each.startsWith(`${path}/`)) {
        return true;
      }
    }
    return false;
  }

  /** Says what is wrong, when that changed since it was last said. */
  tell() {
    if (!this.#dirty) {
      return;
    }
    this.#dirty = false;
    const problems = [...this.#found].map(([path, message]) => {
      const [id, ...inside] = path.split("/");
      // What is after the clips is a part of the last one, such as an effect on it.
      const clips = new Set(inside.filter((part) => !part.startsWith("fx:")));
      const where = [...clips].map((clip) => `In ${clip}: `).join("");
      return { id, message: `${where}${message}` };
    });
    const said = JSON.stringify(problems);
    if (said !== this.#told) {
      this.#told = said;
      this.#tell(problems);
    }
  }
}
