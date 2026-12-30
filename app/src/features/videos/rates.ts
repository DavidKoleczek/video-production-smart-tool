/** The rates offered to press. Any other can be typed. */
export const RATES = ["24", "30", "60"] as const;

const LEAST_RATE = 1;
const MOST_RATE = 240;

export const RATE_PROBLEM = `A number from ${LEAST_RATE} to ${MOST_RATE}`;

/** The frames a second a person typed, such as `29.97` or `12 fps`; null when no video can have that many. */
export function readRate(text: string): number | null {
  const typed = text
    .trim()
    .replace(/\s*fps$/i, "")
    .replace(",", ".");
  if (!/^\d+(\.\d*)?$/.test(typed)) {
    return null;
  }
  // As the NTSC rates are written, which stand for the exact fraction.
  const rate = Number(Number(typed).toFixed(3));
  return rate >= LEAST_RATE && rate <= MOST_RATE ? rate : null;
}
