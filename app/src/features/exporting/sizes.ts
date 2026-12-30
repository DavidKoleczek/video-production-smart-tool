const SIZES = [
  { pixels: 720, label: "720p" },
  { pixels: 1080, label: "1080p" },
  { pixels: 1440, label: "1440p" },
  { pixels: 2160, label: "4K" },
];

type Shape = { width: number; height: number };

/** The pixels of the canvas's shorter side, which a video is exported in unless another size is picked. */
export const ownSize = ({ width, height }: Shape): number =>
  Math.min(width, height);

/** The sizes to export a video in, the smallest first, its own among them. */
export function sizesOf(canvas: Shape): { pixels: number; label: string }[] {
  const own = ownSize(canvas);
  return SIZES.some(({ pixels }) => pixels === own)
    ? SIZES
    : [...SIZES, { pixels: own, label: `${own}p` }].sort(
        (a, b) => a.pixels - b.pixels,
      );
}
