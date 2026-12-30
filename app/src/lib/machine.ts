// What the machine the app runs on calls things, told by `directory`, any path on it: only Windows's have backslashes.
const isWindows = (directory: string) => directory.includes("\\");

/** What the file manager is called on the machine. */
export function fileManager(directory: string): string {
  if (isWindows(directory)) {
    return "File Explorer";
  }
  return navigator.userAgent.includes("Mac") ? "Finder" : "file manager";
}

/** What the trash is called on the machine. */
export function trashName(directory: string): string {
  return isWindows(directory) ? "Recycle Bin" : "trash";
}

/** The path on the machine of what is at `path`, with forward slashes, in `directory`. */
export function pathIn(directory: string, path: string): string {
  const separator = isWindows(directory) ? "\\" : "/";
  return directory + separator + path.replaceAll("/", separator);
}
