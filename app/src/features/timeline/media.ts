import { useEffect, useState } from "react";

import type { Asset, Peaks } from "@/connection/api";
import {
  cacheUrl,
  filmstripOf,
  peaksOf,
  thumbUrl,
} from "@/features/assets/assets";
import type { Strip } from "@/features/timeline/drawing";
import { video } from "@/features/video/video";

const pictures = new Map<string, Promise<HTMLImageElement | null>>();
// Strips of a long video are large once decoded, so only as many are kept as a busy view shows.
const MOST_PICTURES = 60;

function pictureAt(url: string): Promise<HTMLImageElement | null> {
  let picture = pictures.get(url);
  if (!picture) {
    const image = new Image();
    image.src = url;
    picture = image.decode().then(
      () => image,
      () => null,
    );
  }
  // Put back at the end, so the first is the one not asked for the longest.
  pictures.delete(url);
  pictures.set(url, picture);
  if (pictures.size > MOST_PICTURES) {
    pictures.delete(pictures.keys().next().value!);
  }
  return picture;
}

async function stripOf(asset: Asset): Promise<Strip | null> {
  const media = video.get()?.media;
  if (!media) {
    return null;
  }
  const strip = await filmstripOf(asset);
  if (strip) {
    const picture = await pictureAt(cacheUrl(media, strip.file));
    return picture && { strip, picture };
  }
  if (asset.kind !== "image") {
    return null;
  }
  // One only the browser can draw, such as an SVG.
  const picture = await pictureAt(thumbUrl(media, asset));
  return (
    picture && {
      picture,
      strip: {
        file: asset.path,
        count: 1,
        interval: 1,
        tile_width: picture.naturalWidth || 1,
        tile_height: picture.naturalHeight || 1,
      },
    }
  );
}

function useAnswer<Value>(
  asset: Asset | null,
  ask: (asset: Asset) => Promise<Value | null>,
): Value | null {
  const [answer, setAnswer] = useState<{
    asset: Asset;
    value: Value | null;
  } | null>(null);

  useEffect(() => {
    if (!asset) {
      return;
    }
    let isWanted = true;
    void ask(asset).then((value) => {
      if (isWanted) {
        setAnswer({ asset, value });
      }
    });
    return () => {
      isWanted = false;
    };
  }, [asset, ask]);

  // The last answer stays while the list of files is read again, which makes every one of them anew.
  return asset && answer?.asset.path === asset.path ? answer.value : null;
}

/** Frames of a video, or a picture, to draw along its clip; null while there are none. */
export const useStrip = (asset: Asset | null): Strip | null =>
  useAnswer(asset, stripOf);

export const usePeaks = (asset: Asset | null): Peaks | null =>
  useAnswer(asset, peaksOf);
