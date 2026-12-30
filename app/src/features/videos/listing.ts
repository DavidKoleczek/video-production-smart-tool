import type { VideoListing, VideoSummary } from "../../connection/api.gen.ts";

/** The video the app opens on: the one open last, or the one changed last when none was. */
export function startOf({
  videos,
  last,
}: Pick<VideoListing, "videos" | "last">): string | null {
  return last ?? videos[0]?.id ?? null;
}

/** The video to show once the one called `id` is deleted: the next that can be read, or else the one before it. */
export function nextTo(videos: VideoSummary[], id: string): string | null {
  const at = videos.findIndex((video) => video.id === id);
  const others = [
    ...videos.slice(at + 1),
    ...videos.slice(0, Math.max(0, at)).reverse(),
  ];
  return (others.find(({ problem }) => !problem) ?? others[0])?.id ?? null;
}

/** The videos with every word of `query` in their title or their folder's name. */
export function matching(
  videos: VideoSummary[],
  query: string,
): VideoSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return videos.filter(({ id, title }) => {
    const text = `${title} ${id}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
