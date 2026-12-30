import type { Sequence } from "../connection/api.gen.ts";

/** The NTSC rates, which are written rounded and mean an exact fraction. */
const NTSC = [24, 30, 48, 60, 120];

// Less than what tells two frames apart, and more than what is lost in working with fractions.
const TINY = 1e-6;

const ntscOf = (fps: number) =>
  NTSC.find((whole) => Math.abs(fps - whole / 1.001) < 0.005);

/** The exact rate `fps` stands for: 29.97 is 30000/1001. */
export function exactRate(fps: number): number {
  const ntsc = ntscOf(fps);
  return ntsc === undefined ? fps : (ntsc * 1000) / 1001;
}

/** How many frames a timecode counts to a second: for an NTSC rate, those of the whole rate it is just under. */
export function countedRate(fps: number): number {
  return ntscOf(fps) ?? fps;
}

/** The frame a second starts with, as a timecode counts them. */
function firstOf(second: number, fps: number): number {
  return Math.ceil(second * countedRate(fps) - TINY);
}

/**
 * The frame on screen at `time`, by the one rule everything goes by. Not `Math.round`, which differs from Python's
 * `round` on halves.
 */
export function frameAt(time: number, fps: number): number {
  return Math.floor(time * exactRate(fps) + 0.5);
}

/** Seconds as the document keeps them, to the microsecond. */
export function settled(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e6;
}

/** When `frame` starts. */
export function timeOf(frame: number, fps: number): number {
  return settled(frame / exactRate(fps));
}

/** `time` moved to the nearest frame's start. */
export function onFrame(time: number, fps: number): number {
  return timeOf(frameAt(time, fps), fps);
}

/** How long one frame is on screen. */
export function frameLength(fps: number): number {
  return 1 / exactRate(fps);
}

/** Whether two moments are the same frame, which is what touching means on a track. */
export function sameFrame(a: number, b: number, fps: number): boolean {
  return frameAt(a, fps) === frameAt(b, fps);
}

/** Where a clip or a marker ends. */
export function endOf(item: { start: number; duration: number }): number {
  return settled(item.start + item.duration);
}

/** How long a sequence plays: to the end of its last clip. */
export function lengthOf(sequence: Sequence | undefined): number {
  return Object.values(sequence?.clips ?? {}).reduce(
    (end, clip) => Math.max(end, endOf(clip)),
    0,
  );
}

const two = (value: number) => String(value).padStart(2, "0");

/** A moment as an editor writes it: `0:04:12`, minutes, seconds, and frames, with hours in front once there are any. */
export function timecode(time: number, fps: number): string {
  const total = Math.max(0, frameAt(time, fps));
  const seconds = Math.floor(total / countedRate(fps) + TINY);
  const frames = total - firstOf(seconds, fps);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const start = hours > 0 ? `${hours}:${two(minutes)}` : String(minutes);
  return `${start}:${two(seconds % 60)}:${two(frames)}`;
}

/** A length in seconds for a label, such as "4.2 s" or "1:12.5". */
export function lengthLabel(seconds: number): string {
  if (seconds < 60) {
    return `${Number(seconds.toFixed(seconds < 1 ? 2 : 1))} s`;
  }
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)}:${rest < 9.95 ? "0" : ""}${rest.toFixed(1)}`;
}

/** What a person typed for a time, as `timecode` writes it, or seconds such as `4.5`; null when it is neither. */
export function parseTime(text: string, fps: number): number | null {
  const typed = text.trim().replace(/\s*s$/, "");
  if (/^\d+(\.\d+)?$/.test(typed)) {
    return settled(Number(typed));
  }
  const parts = typed.split(":");
  if (
    parts.length < 2 ||
    parts.length > 4 ||
    !parts.every((part) => /^\d+$/.test(part))
  ) {
    return null;
  }
  const numbers = parts.map(Number);
  const frames = numbers.pop() ?? 0;
  const seconds = numbers.reduce((sum, part) => sum * 60 + part, 0);
  return timeOf(firstOf(seconds, fps) + frames, fps);
}
