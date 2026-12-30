const whole = new Intl.NumberFormat();
const tenths = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** A number of things in words, such as "1 clip" or "3 clips". */
export function countLabel(count: number, one: string, many = `${one}s`) {
  return `${whole.format(count)} ${count === 1 ? one : many}`;
}

/** A time that runs, such as "0:07" or "1:02:03". */
export function clockLabel(seconds: number): string {
  const whole = Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, "0");
  const [hours, minutes] = [Math.floor(whole / 3600), Math.floor(whole / 60)];
  return hours > 0
    ? `${hours}:${two(minutes % 60)}:${two(whole % 60)}`
    : `${minutes}:${two(whole % 60)}`;
}

/** A file's size, such as "840 KB" or "12.4 MB". */
export function sizeLabel(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return `${tenths.format(size)} ${units[unit]}`;
}
