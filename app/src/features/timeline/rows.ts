import type { Sequence, Track } from "../../connection/api.gen.ts";
import { tracksOf, type Kind } from "../../timeline/edits.ts";

/** A track as it is laid out, in pixels from the top of the first. */
export type Row = { track: Track; top: number; height: number };

export type Layout = {
  /** From the top: the visual tracks, the last of them first, then the audio tracks. */
  rows: Row[];
  /** Where the audio tracks start. */
  divider: number;
  height: number;
};

/** Room over the first row and under the last, where something dropped gets a track of its own. */
export const PAD = 22;
/** Between a row's edge and the clips on it. */
export const INSET = 4;
export const LEAST_HEIGHT = 28;
export const MOST_HEIGHT = 200;
const DIVIDER = 5;

const HEIGHTS = { picture: 64, made: 44, sound: 48, empty: LEAST_HEIGHT };

/** How high each track is until a person makes it another height: by what is on it. */
function usualHeights(sequence: Sequence): Map<string, number> {
  const heights = new Map<string, number>();
  const kinds = new Map(sequence.tracks.map(({ id, kind }) => [id, kind]));
  for (const { track, content } of Object.values(sequence.clips)) {
    const wanted =
      kinds.get(track) === "audio"
        ? HEIGHTS.sound
        : content.type === "media"
          ? HEIGHTS.picture
          : HEIGHTS.made;
    heights.set(track, Math.max(wanted, heights.get(track) ?? 0));
  }
  return heights;
}

export function layoutOf(sequence: Sequence): Layout {
  const usual = usualHeights(sequence);
  const rows: Row[] = [];
  let top = PAD;
  const stack = (tracks: Track[]) => {
    for (const track of tracks) {
      const height = track.height ?? usual.get(track.id) ?? HEIGHTS.empty;
      rows.push({ track, top, height });
      top += height;
    }
  };
  stack(tracksOf(sequence, "visual").toReversed());
  const divider = top;
  top += DIVIDER;
  stack(tracksOf(sequence, "audio"));
  return { rows, divider: divider + DIVIDER, height: top + PAD };
}

export function isSameLayout(a: Layout, b: Layout): boolean {
  return (
    a.height === b.height &&
    a.divider === b.divider &&
    a.rows.length === b.rows.length &&
    a.rows.every(
      (row, index) =>
        row.track === b.rows[index].track &&
        row.top === b.rows[index].top &&
        row.height === b.rows[index].height,
    )
  );
}

export function rowAt({ rows }: Layout, y: number): Row | null {
  return rows.find((row) => y >= row.top && y < row.top + row.height) ?? null;
}

const ofKind = ({ rows }: Layout, kind: Kind) =>
  rows.filter((row) => row.track.kind === kind);

/**
 * Which of the tracks of `kind`, counted as the document lists them, something held at `y` is for. One past the last
 * stands for a new track, over the first row or under the last.
 */
export function indexAt(layout: Layout, kind: Kind, y: number): number {
  const rows = ofKind(layout, kind);
  const at = rows.findIndex((row) => y < row.top + row.height);
  if (kind === "visual") {
    return rows.length > 0 && y < rows[0].top
      ? rows.length
      : at === -1
        ? 0
        : rows.length - 1 - at;
  }
  return at === -1 ? rows.length : at;
}

/** Where a clip on `track` is drawn: on its row, or for a track there is no row for yet, where that one will be. */
export function placeOf(
  layout: Layout,
  track: string,
  kind: Kind,
): { top: number; height: number; isNew: boolean } {
  const row = layout.rows.find((each) => each.track.id === track);
  return row
    ? {
        top: row.top + INSET,
        height: row.height - 2 * INSET,
        isNew: false,
      }
    : {
        top: kind === "visual" ? 2 : layout.height - PAD + 2,
        height: PAD - 4,
        isNew: true,
      };
}

/** Where among the tracks of its kind a track dragged by its header to `y` goes, and where to draw the line for it. */
export function slotAt(
  layout: Layout,
  id: string,
  y: number,
): { index: number; line: number } | null {
  const kind = layout.rows.find((row) => row.track.id === id)?.track.kind;
  if (!kind) {
    return null;
  }
  const rows = ofKind(layout, kind);
  const over = rows.filter((row) => y > row.top + row.height / 2).length;
  const last = rows[rows.length - 1];
  const line = over < rows.length ? rows[over].top : last.top + last.height;
  const from = rows.findIndex((row) => row.track.id === id);
  const at = over > from ? over - 1 : over;
  return { index: kind === "visual" ? rows.length - 1 - at : at, line };
}
