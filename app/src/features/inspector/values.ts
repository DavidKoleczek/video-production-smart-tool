import type {
  Choice,
  JsonValue,
  Parameter,
  VideoDocument,
} from "../../connection/api.gen.ts";
import { isAnimated, type Value } from "../../timeline/animate.ts";
import { isSame } from "../../timeline/merge.ts";

/** What stands for the values of several things that are not all the same. */
export const MIXED = Symbol("mixed");
export type Shared<Item> = Item | typeof MIXED;

export const mixedLabel = (value: unknown) =>
  value === MIXED ? "Mixed" : undefined;

/** How every full-width field of the inspector is sized. */
export const FIELD = "h-7 w-full gap-1.5 px-2";

/** Tighter horizontal padding for paired 2-column fields (X/Y, W/H, timecodes, crop). */
export const COMPACT_FIELD = "h-7 w-full gap-1 px-1.5";

/** The value all of `values` have, or that they differ. */
export function shared<Item>(values: Item[]): Shared<Item> {
  return values.every((value) => isSame(value, values[0])) ? values[0] : MIXED;
}

/** `params` with one set to `value`, or left out when that is what it is by itself. */
export function withParam(
  params: Record<string, Value>,
  { id, default: usual }: Parameter,
  value: Value,
): Record<string, Value> {
  const rest = Object.fromEntries(
    Object.entries(params).filter(([each]) => each !== id),
  );
  return !isAnimated(value) && isSame(value, usual)
    ? rest
    : { ...rest, [id]: value };
}

/** The parameters under each heading, those with none first and the headings in the order they come up. */
export function grouped(
  parameters: Parameter[],
): { group: string | null; members: Parameter[] }[] {
  const groups = new Map<string | null, Parameter[]>([[null, []]]);
  for (const parameter of parameters) {
    groups.set(parameter.group, [
      ...(groups.get(parameter.group) ?? []),
      parameter,
    ]);
  }
  return [...groups]
    .map(([group, members]) => ({ group, members }))
    .filter(({ members }) => members.length > 0);
}

export const decimalsOf = (step: number): number =>
  (String(step).split(".")[1] ?? "").length;

export const rounded = (value: number, places: number): number =>
  Number(value.toFixed(places));

/** How a number parameter behaves in its field, with what its manifest leaves out worked out from the rest. */
export function rangeOf({ min, max, soft_min, soft_max, step }: Parameter): {
  min: number;
  max: number;
  softMin: number;
  softMax: number;
  step: number;
} {
  const least = min ?? -Infinity;
  const most = max ?? Infinity;
  const softMin = soft_min ?? least;
  const softMax = soft_max ?? most;
  const across = softMax - softMin;
  return {
    min: least,
    max: most,
    softMin,
    softMax,
    step: step ?? (across <= 2 ? 0.01 : across <= 20 ? 0.1 : 1),
  };
}

const MOST_SEGMENTS = 4;
const MOST_LETTERS = 20;

/** Whether choices are few and short enough to show side by side. */
export function fitsSideBySide(choices: Choice[]): boolean {
  return (
    choices.length > 0 &&
    choices.length <= MOST_SEGMENTS &&
    choices.reduce((sum, { label }) => sum + label.length, 0) <= MOST_LETTERS
  );
}

const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

export const isColor = (value: unknown): value is string =>
  typeof value === "string" && COLOR.test(value);

/** What a person typed for a color as the document has one, with or without its #, or in three digits; or null. */
export function parseColor(text: string): string | null {
  const digits = text.trim().replace(/^#/, "").toLowerCase();
  const long = /^[0-9a-f]{3}$/.test(digits)
    ? [...digits].map((digit) => digit + digit).join("")
    : digits;
  return isColor(`#${long}`) ? `#${long}` : null;
}

/** The colors set anywhere in a video, those used most first. */
export function colorsOf(document: VideoDocument): string[] {
  const counts = new Map<string, number>();
  const look = (value: unknown) => {
    if (isColor(value)) {
      const color = value.toLowerCase();
      counts.set(color, (counts.get(color) ?? 0) + 1);
    } else if (typeof value === "object" && value !== null) {
      Object.values(value).forEach(look);
    }
  };
  look(document.canvas.background);
  look(document.sequences);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([color]) => color);
}

/** What a person typed as JSON, or why it is not. */
export function parseJson(
  text: string,
): { value: JsonValue } | { problem: string } {
  try {
    return { value: JSON.parse(text) as JsonValue };
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    // Where it is comes after as a line and a column, which say more than a count of letters.
    return {
      problem: `Not JSON yet: ${reason.replace(/ in JSON at position \d+/, "")}`,
    };
  }
}
