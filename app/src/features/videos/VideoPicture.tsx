import { useState } from "react";

import { Icon } from "@/components/ui/icon";
import type { VideoSummary } from "@/connection/api";
import { cn } from "@/lib/utils";

const PASTELS = [
  "bg-pastel-blue",
  "bg-pastel-lilac",
  "bg-pastel-rose",
  "bg-pastel-peach",
  "bg-pastel-butter",
  "bg-pastel-mint",
  "bg-pastel-sage",
];

/** The pastel a video without a picture sits on, always the same for the same video. */
function pastelOf(id: string): string {
  const sum = [...id].reduce(
    (total, letter) => total + letter.charCodeAt(0),
    0,
  );
  return PASTELS[sum % PASTELS.length];
}

/** A picture of a video, small in a list; its shape on a color where it has none. */
export function VideoPicture({
  video: { id, poster, problem, width, height },
}: {
  video: VideoSummary;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const isPictured = poster !== null && broken !== poster;
  return (
    <span
      className={cn(
        "grid h-9 w-16 shrink-0 place-items-center overflow-hidden rounded-sm text-on-pastel",
        problem
          ? "bg-pastel-stone"
          : isPictured
            ? "border border-line bg-canvas"
            : pastelOf(id),
      )}
    >
      {isPictured ? (
        <img
          src={poster}
          alt=""
          loading="lazy"
          onError={() => setBroken(poster)}
          className="size-full object-contain"
        />
      ) : problem ? (
        <Icon name="warning" />
      ) : (
        <span
          className="max-w-9 border border-current"
          style={{
            aspectRatio: width / height,
            ...(width > height ? { width: 28 } : { height: 22 }),
          }}
        />
      )}
    </span>
  );
}
