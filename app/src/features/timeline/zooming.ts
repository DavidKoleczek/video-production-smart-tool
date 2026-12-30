/** What the lanes show: how many pixels a second is, and the second at their left edge. */
export type Window = { scale: number; from: number };

/** What there is to show, and the width it is shown in. */
export type Extent = { width: number; length: number; fps: number };

// A video with nothing in it yet shows this much time, for something to be dropped at.
const EMPTY_SECONDS = 30;
// Room after the last clip when everything fits, so its end can be grabbed and something can follow it.
const FIT_ROOM = 1.05;
const LEAST_FIT_SECONDS = 2;
// However short the video, this much time can be brought into view.
const MOST_SECONDS = 60;
const MOST_PER_FRAME = 20;
export const PAGE_MARGIN = 50;

/** Pixels a second at which all of it shows. */
export function fitScale({ width, length }: Extent): number {
  const seconds =
    length > 0 ? Math.max(LEAST_FIT_SECONDS, length * FIT_ROOM) : EMPTY_SECONDS;
  return Math.max(1, width) / seconds;
}

/** The least and the most pixels a second can be. */
export function scaleLimits(extent: Extent): { least: number; most: number } {
  const fit = fitScale(extent);
  return {
    // Before the width is known there is still a scale, since nothing is as wide as none.
    least: Math.min(fit, Math.max(1, extent.width) / MOST_SECONDS),
    most: Math.max(fit, extent.fps * MOST_PER_FRAME),
  };
}

/** `from` where something is in view: not before the start, and not further than the end at the middle. */
export function heldFrom(
  from: number,
  scale: number,
  { width, length }: Extent,
): number {
  return Math.max(0, Math.min(from, length - width / 2 / scale));
}

/** Zoomed by `factor` with the moment at `anchor`, in pixels from the left edge, staying where it is. */
export function zoomedAt(
  window: Window,
  anchor: number,
  factor: number,
  extent: Extent,
): Window {
  const { least, most } = scaleLimits(extent);
  const scale = Math.min(most, Math.max(least, window.scale * factor));
  const time = window.from + anchor / window.scale;
  return { scale, from: heldFrom(time - anchor / scale, scale, extent) };
}

/** Where a scale is on a slider from 0 to 1, on which each step zooms by as much as the last. */
export function sliderOf(scale: number, extent: Extent): number {
  const { least, most } = scaleLimits(extent);
  return most > least
    ? Math.min(1, Math.max(0, Math.log(scale / least) / Math.log(most / least)))
    : 0;
}

export function scaleOf(slider: number, extent: Extent): number {
  const { least, most } = scaleLimits(extent);
  return least * (most / least) ** slider;
}

/**
 * Where to scroll so that `time` is in view, with a little of what is before it; null when it is in view already. It
 * leaves the view `ahead` pixels before its right edge.
 */
export function pageTo(
  time: number,
  { scale, from }: Window,
  width: number,
  ahead = 0,
): number | null {
  const margin = Math.min(PAGE_MARGIN, width / 4);
  const x = (time - from) * scale;
  return x >= 0 && x <= width - Math.min(ahead, margin)
    ? null
    : Math.max(0, time - margin / scale);
}

/** How much a turn of the wheel zooms: a quarter a notch, and a pinch on a trackpad by as much as it moved. */
export function wheelFactor(delta: number): number {
  const isPinch = Math.abs(delta) < 40;
  return Math.exp(-delta * (isPinch ? 0.01 : Math.log(1.25) / 100));
}
