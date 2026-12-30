import type { Clip } from "../../connection/api.gen.ts";
import { isAnimated } from "../../timeline/animate.ts";

/** Every moment, in seconds from its start, at which a value of a clip has a key. */
export function keyTimes(clip: Clip): number[] {
  const { layout, sound, effects, content } = clip;
  const values: unknown[] = [
    layout.x,
    layout.y,
    layout.scale,
    layout.rotation,
    layout.opacity,
    sound.gain_db,
    sound.pan,
    ...effects.flatMap((effect) => Object.values(effect.params)),
    ...(content.type === "generated" ? Object.values(content.params) : []),
  ];
  const times = values.flatMap((value) =>
    isAnimated(value) ? value.$keys.map(({ t }) => t) : [],
  );
  return [...new Set(times)].toSorted((a, b) => a - b);
}
