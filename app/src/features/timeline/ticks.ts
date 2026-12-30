import {
  countedRate,
  exactRate,
  timecode,
  timeOf,
} from "../../timeline/time.ts";

// Closer than this, labels run into each other and ticks into a gray band.
const LEAST_LABEL = 80;
const LEAST_TICK = 8;

// Those of these that a second divides into are used, so there is always a label on each whole second.
const FRAMES = [1, 2, 3, 5, 6, 8, 10, 12, 15, 20, 30];
const SECONDS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400,
];

/** How far apart a ruler's labels and its ticks are, in frames. */
export type Spacing = { label: number; tick: number };

/** Whether `frames` is some number of steps, which are fractions where a second is no whole number of frames. */
function isSteps(frames: number, step: number): boolean {
  const steps = frames / step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

export function spacingAt(scale: number, fps: number): Spacing {
  const second = countedRate(fps);
  const perFrame = scale / exactRate(fps);
  const steps = [
    // Every frame is labelled once there is room for it, also where seconds start between two of them.
    ...FRAMES.filter(
      (frames) => frames < second && (frames === 1 || isSteps(second, frames)),
    ),
    ...SECONDS.map((seconds) => seconds * second),
  ];
  const label =
    steps.find((frames) => frames * perFrame >= LEAST_LABEL) ??
    steps[steps.length - 1];
  // A label's stretch is divided only into steps that a label could have been put at as well.
  const tick =
    steps.find(
      (frames) => isSteps(label, frames) && frames * perFrame >= LEAST_TICK,
    ) ?? label;
  return { label, tick };
}

export type Tick = { time: number; label: string | null };

const two = (value: number) => String(value).padStart(2, "0");

function labelOf(frame: number, spacing: Spacing, fps: number): string {
  const second = countedRate(fps);
  if (spacing.label < second) {
    return timecode(timeOf(frame, fps), fps);
  }
  const seconds = Math.round(frame / second);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}

/** The ticks between two moments, each with its label when it has one. */
export function ticksBetween(
  from: number,
  to: number,
  spacing: Spacing,
  fps: number,
): Tick[] {
  const rate = exactRate(fps);
  const first = Math.max(0, Math.floor((from * rate) / spacing.tick));
  const last = Math.ceil((to * rate) / spacing.tick);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
    const frame = (first + index) * spacing.tick;
    return {
      time: timeOf(frame, fps),
      label: isSteps(frame, spacing.label)
        ? labelOf(frame, spacing, fps)
        : null,
    };
  });
}
