import type {
  Asset,
  Clip,
  Component,
  Marker,
  Track,
  VideoDocument,
} from "../connection/api.gen.ts";

export type LabelColor = NonNullable<Marker["color"]>;

/** What a clip is, for its icon and the label it has until a person gives it another. */
export type ClipKind =
  "video" | "image" | "audio" | "title" | "graphic" | "sequence" | "missing";

/** What a clip's name, kind, and label are worked out from beside the clip. */
export type Known = {
  document: VideoDocument;
  assets: Map<string, Asset>;
  components: Map<string, Component>;
};

/** The part of a path after its folders, without its extension. */
function fileName(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|gif)$/i;
const AUDIO = /\.(wav|mp3|m4a|aac|flac|ogg|oga|opus)$/i;

export function kindOf(clip: Clip, known: Known): ClipKind {
  const { content } = clip;
  if (content.type === "sequence") {
    return content.sequence in known.document.sequences
      ? "sequence"
      : "missing";
  }
  if (content.type === "generated") {
    const component = known.components.get(content.component);
    if (!component || component.problem !== null) {
      return "missing";
    }
    return component.category === "Titles" ? "title" : "graphic";
  }
  const asset = known.assets.get(content.asset);
  if (!asset) {
    return "missing";
  }
  if (asset.kind !== "other") {
    return asset.kind;
  }
  return AUDIO.test(asset.path)
    ? "audio"
    : VIDEO.test(asset.path)
      ? "video"
      : "missing";
}

/** The words a component's clip shows, which name it better than the component does. */
function wordsOf(clip: Clip): string | null {
  if (clip.content.type !== "generated") {
    return null;
  }
  for (const id of ["text", "title", "name", "label"]) {
    const value = clip.content.params[id];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim().replace(/\s+/g, " ");
    }
  }
  return null;
}

/** What a clip is called on the timeline. */
export function nameOf(clip: Clip, known: Known): string {
  if (clip.name) {
    return clip.name;
  }
  const { content } = clip;
  if (content.type === "sequence") {
    return known.document.sequences[content.sequence]?.name ?? content.sequence;
  }
  if (content.type === "media") {
    return fileName(content.asset);
  }
  return (
    wordsOf(clip) ??
    known.components.get(content.component)?.title ??
    fileName(content.component)
  );
}

const KIND_COLORS: Record<ClipKind, LabelColor> = {
  video: "blue",
  image: "sage",
  audio: "rose",
  title: "lilac",
  graphic: "peach",
  sequence: "stone",
  missing: "stone",
};

/** What sound is for. */
export type Role = "voice" | "music" | "effect";

const VOICE = /voice|narrat|dialog|speech|microphone|\bvo\b/i;
const MUSIC = /music|score|song|\bbed\b/i;

/** What a sound, or a track of them, is for, going by what it is called. */
export function roleOf(name: string): Role {
  return VOICE.test(name) ? "voice" : MUSIC.test(name) ? "music" : "effect";
}

const ROLE_COLORS: Record<Role, LabelColor> = {
  voice: "butter",
  music: "mint",
  effect: KIND_COLORS.audio,
};

/** The label a clip has: the one it was given, else its kind's, where sound goes by what its track is for. */
export function colorOf(
  clip: Clip,
  track: Track | undefined,
  known: Known,
): LabelColor {
  if (clip.color) {
    return clip.color;
  }
  const kind = kindOf(clip, known);
  if (kind === "audio" || track?.kind === "audio") {
    return ROLE_COLORS[roleOf(track?.name ?? track?.id ?? "")];
  }
  return KIND_COLORS[kind];
}

/** What a track is called: the name it was given, else what it is and which of its kind. */
export function trackName(track: Track, tracks: Track[]): string {
  if (track.name) {
    return track.name;
  }
  const index = tracks
    .filter((each) => each.kind === track.kind)
    .indexOf(track);
  return `${track.kind === "visual" ? "Video" : "Audio"} ${index + 1}`;
}

/** A track's short tag, such as V2 or A1. */
export function trackTag(track: Track, tracks: Track[]): string {
  const index = tracks
    .filter((each) => each.kind === track.kind)
    .indexOf(track);
  return `${track.kind === "visual" ? "V" : "A"}${index + 1}`;
}
