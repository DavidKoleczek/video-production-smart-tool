/** How tall each of `count` bars of a waveform is, from 0 to 1, with the loudest reaching the top so a quiet file shows. */
export function barsOf(peaks: number[], count: number): number[] {
  if (peaks.length === 0) {
    return [];
  }
  const step = peaks.length / count;
  const bars = Array.from({ length: count }, (_, index) => {
    let most = 0;
    const end = Math.max(
      Math.floor(index * step) + 1,
      Math.floor((index + 1) * step),
    );
    for (let at = Math.floor(index * step); at < end; at += 1) {
      most = Math.max(most, peaks[at] ?? 0);
    }
    return most;
  });
  // Silence stays silent rather than being raised to noise.
  const loudest = Math.max(0.02, ...bars);
  return bars.map((bar) => bar / loudest);
}

/** The bars as one path in a box `count` wide and 1 high, around its middle. */
export function barsPath(bars: number[]): string {
  return bars
    .map((bar, index) => {
      const height = Math.max(0.06, bar * 0.8);
      const top = (1 - height) / 2;
      return `M${index + 0.2} ${top.toFixed(3)}h0.6v${height.toFixed(3)}h-0.6z`;
    })
    .join("");
}
