import type { JsonValue, Key, Keys, Parameter } from "../connection/api.gen.ts";
import { settled } from "./time.ts";

/** A value that may change over its clip. */
export type Value = Keys | JsonValue;
export type Ease = Key["ease"];

/** The named eases, as the curves CSS gives the same names. */
export const CURVES: Record<string, [number, number, number, number]> = {
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
  "in-out": [0.42, 0, 0.58, 1],
};
// Two keys closer than this are the same moment.
const SAME_MOMENT = 0.0005;

export function isAnimated(value: unknown): value is Keys {
  return typeof value === "object" && value !== null && "$keys" in value;
}

/** How far along a curve is at `x`, both from 0 to 1: a cubic Bezier from 0,0 to 1,1, as CSS defines one. */
function bezier(
  [x1, y1, x2, y2]: [number, number, number, number],
  x: number,
): number {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  // Halved to well under a pixel or a level of color on any screen.
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (at(x1, x2, middle) < x) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return at(y1, y2, (low + high) / 2);
}

/** `progress`, from 0 to 1, as `ease` bends it. */
export function eased(ease: Ease, progress: number): number {
  if (progress <= 0) {
    return 0;
  }
  if (progress >= 1) {
    return 1;
  }
  if (ease === "linear") {
    return progress;
  }
  if (ease === "hold") {
    return 0;
  }
  return bezier(typeof ease === "string" ? CURVES[ease] : ease, progress);
}

const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

function channels(color: string): number[] {
  const hex = color.length === 7 ? `${color}ff` : color;
  return [1, 3, 5, 7].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

/** What is `amount` of the way from `from` to `to`. Only numbers and colors have anything between them. */
function between(from: JsonValue, to: JsonValue, amount: number): JsonValue {
  if (typeof from === "number" && typeof to === "number") {
    return from + (to - from) * amount;
  }
  if (
    typeof from === "string" &&
    typeof to === "string" &&
    COLOR.test(from) &&
    COLOR.test(to)
  ) {
    const start = channels(from);
    const mixed = channels(to).map((channel, index) =>
      Math.round(start[index] + (channel - start[index]) * amount)
        .toString(16)
        .padStart(2, "0"),
    );
    return `#${mixed.join("")}`;
  }
  return amount < 1 ? from : to;
}

/** What `value` is `t` seconds into its clip. */
export function valueAt(value: Value, t: number): JsonValue {
  if (!isAnimated(value)) {
    return value;
  }
  const keys = value.$keys;
  const next = keys.findIndex((key) => key.t > t);
  if (next === 0) {
    return keys[0].v;
  }
  if (next === -1) {
    return keys[keys.length - 1].v;
  }
  const from = keys[next - 1];
  const to = keys[next];
  return between(
    from.v,
    to.v,
    eased(from.ease, (t - from.t) / (to.t - from.t)),
  );
}

/** `valueAt` for what is always a number, such as a clip's scale. */
export function numberAt(value: Keys | number, t: number): number {
  const now = valueAt(value, t);
  return typeof now === "number" ? now : 0;
}

/** Every parameter of a component at `t`: what was set on it, and the defaults of the rest. */
export function paramsAt(
  parameters: Parameter[],
  params: Record<string, Value>,
  t: number,
): Record<string, JsonValue> {
  const values: Record<string, JsonValue> = {};
  for (const { id, default: usual } of parameters) {
    values[id] = usual;
  }
  for (const [id, value] of Object.entries(params)) {
    values[id] = valueAt(value, t);
  }
  return values;
}

/** The key of `value` at `t`, when it has one there. */
export function keyAt(value: Value, t: number): Key | undefined {
  return isAnimated(value)
    ? value.$keys.find((key) => Math.abs(key.t - t) < SAME_MOMENT)
    : undefined;
}

/** `value` with a key of `v` at `t`, in place of one that is there. A constant starts to change from here. */
export function withKey(
  value: Value,
  t: number,
  v: JsonValue,
  ease: Ease = "in-out",
): Keys {
  const keys = isAnimated(value) ? value.$keys : [];
  const there = keyAt(value, t);
  const key: Key = there ? { ...there, v } : { t: settled(t), v, ease };
  return {
    $keys: [...keys.filter((each) => each !== there), key].sort(
      (a, b) => a.t - b.t,
    ),
  };
}

/** `value` without its key at `t`; the constant it holds there once that was the last. */
export function withoutKey(value: Value, t: number): Value {
  const there = keyAt(value, t);
  if (!isAnimated(value) || !there) {
    return value;
  }
  const keys = value.$keys.filter((key) => key !== there);
  return keys.length > 0 ? { $keys: keys } : there.v;
}

/**
 * `value` set to `v` as a person sets it while looking at `t`: a key there when it already changes over the clip, and
 * the constant otherwise.
 */
export function withValueAt(value: Value, t: number, v: JsonValue): Value {
  return isAnimated(value) ? withKey(value, t, v) : v;
}

/** The key `value` goes by at `t`: the last one there or before, whose ease leads to the next. */
export function keyBefore(value: Value, t: number): Key | undefined {
  return isAnimated(value)
    ? value.$keys.findLast((key) => key.t < t + SAME_MOMENT)
    : undefined;
}

/** `value` with the way it goes on from its key at or before `t` changed. */
export function withEase(value: Value, t: number, ease: Ease): Value {
  const from = keyBefore(value, t);
  return isAnimated(value) && from
    ? {
        $keys: value.$keys.map((key) =>
          key === from ? { ...key, ease } : key,
        ),
      }
    : value;
}

/** `value` with every key moved by `seconds`, as when its clip's start is trimmed and the picture stays put. */
export function shifted<Kept extends Value>(
  value: Kept,
  seconds: number,
): Kept {
  if (!isAnimated(value) || seconds === 0) {
    return value;
  }
  return {
    $keys: value.$keys.map((key) => ({ ...key, t: settled(key.t + seconds) })),
  } as Kept;
}
