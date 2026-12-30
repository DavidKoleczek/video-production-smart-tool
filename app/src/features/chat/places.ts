import type { LinkedFolder } from "../../connection/api.gen.ts";
import { baseName, folderOf, joined, within } from "../../lib/paths.ts";
import { EXPORTS, REFERENCES, TOP } from "../assets/tree.ts";

/** What a link in a chat leads to in the app. */
export type Place =
  | { kind: "file" | "export"; video: string; path: string }
  /** The video is null for a component that all of the workspace's share. */
  | { kind: "component"; video: string | null; ref: string }
  | { kind: "video"; video: string };

const COMPONENTS = "components";
const slashed = (path: string) => path.replaceAll("\\", "/");

/** The path a link has, with forward slashes; null when it leads to something other than a file. */
function pathOf(href: string): string | null {
  // One letter before the colon is a drive.
  if (/^(?!file:)[a-z][a-z\d+.-]+:/i.test(href)) {
    return null;
  }
  let path = href;
  try {
    path = decodeURIComponent(href);
  } catch {
    // A lone percent sign, which is then part of a name.
  }
  const parts = slashed(path)
    .replace(/^file:\/\/(localhost(?=\/))?/i, "")
    .replace(/^\/(?=[a-z]:\/)/i, "")
    // The line of a file, as agents add it.
    .replace(/(#L\d+(-L?\d+)?|:\d+(:\d+)?)$/, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter((part) => part !== ".");
  return parts.includes("..") ? null : parts.join("/");
}

/**
 * What `href` leads to in the app, from a chat about the video in `directory`; null when the app has nowhere to show it.
 * Agents write whole paths, and paths from the video's folder or from the workspace.
 */
export function placeOf(
  href: string,
  directory: string,
  linked: LinkedFolder[] = [],
): Place | null {
  const path = pathOf(href);
  if (path === null) {
    return null;
  }
  // Windows takes a path in any case.
  const cased = (text: string) =>
    directory.includes("\\") ? text.toLowerCase() : text;
  const inside = (folder: string) =>
    within(cased(path), cased(folder)) ? path.slice(folder.length + 1) : null;
  const here = slashed(directory);
  const videos = folderOf(here);
  const id = baseName(here);

  let found: string | null;
  if (/^([a-z]:)?\//i.test(path)) {
    for (const link of linked) {
      const rest = inside(slashed(link.folder).replace(/\/+$/, ""));
      if (rest !== null) {
        return {
          kind: "file",
          video: id,
          path: rest ? joined(link.path, rest) : link.path,
        };
      }
    }
    found = inside(videos);
  } else {
    found = inside(baseName(videos)) ?? joined(id, path);
  }
  if (!found) {
    return null;
  }

  const [top, ...rest] = found.split("/");
  if (top === COMPONENTS) {
    return rest[0]
      ? { kind: "component", video: null, ref: `shared/${rest[0]}` }
      : null;
  }
  if (top.startsWith(".")) {
    return null;
  }
  const inVideo = rest.join("/");
  if (inVideo === "" || inVideo === "video.json") {
    return { kind: "video", video: top };
  }
  if (within(inVideo, TOP) || within(inVideo, REFERENCES)) {
    return { kind: "file", video: top, path: inVideo };
  }
  if (rest[0] === COMPONENTS && rest[1]) {
    return { kind: "component", video: top, ref: `local/${rest[1]}` };
  }
  return rest[0] === EXPORTS && rest.length === 2 && /\.mp4$/i.test(rest[1])
    ? { kind: "export", video: top, path: inVideo }
    : null;
}
