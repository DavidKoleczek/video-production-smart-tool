import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";

import { Icon } from "@/components/ui/icon";
import type { Asset, Filmstrip } from "@/connection/api";
import {
  cacheUrl,
  filmstripOf,
  peaksOf,
  thumbUrl,
} from "@/features/assets/assets";
import type { Use } from "@/features/assets/uses";
import { usedParts } from "@/features/assets/tree";
import { barsOf, barsPath } from "@/features/assets/waveform";
import { video } from "@/features/video/video";
import { splitName } from "@/lib/paths";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const BARS = 24;
// A video often opens on black, so its picture is of a moment later.
const POSTER_SECONDS = 1;
// Under a picture that can be seen through, whose lines could be the color of the pane.
const CHECKER =
  "repeating-conic-gradient(var(--checker-a) 0 25%, var(--checker-b) 0 50%) 0 0 / 8px 8px";

/** Whether the element has come near the view, for what is only worth making once it has. */
function useSeen(element: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !element.current) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setSeen(true),
      { rootMargin: "120px" },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [seen, element]);
  return seen;
}

function Waveform({ asset }: { asset: Asset }) {
  const root = useRef<HTMLDivElement>(null);
  const seen = useSeen(root);
  const [path, setPath] = useState("");
  useEffect(() => {
    let wanted = true;
    if (seen) {
      void peaksOf(asset).then((peaks) => {
        if (wanted && peaks) {
          setPath(barsPath(barsOf(peaks.peaks, BARS)));
        }
      });
    }
    return () => {
      wanted = false;
    };
  }, [seen, asset]);
  return (
    <div
      ref={root}
      className="grid size-full place-items-center bg-pastel-rose text-on-pastel"
    >
      {path ? (
        <svg
          viewBox={`0 0 ${BARS} 1`}
          preserveAspectRatio="none"
          aria-hidden
          className="size-full"
        >
          <path d={path} fill="currentColor" />
        </svg>
      ) : (
        <Icon name={asset.has_audio ? "waveform" : "warning"} />
      )}
    </div>
  );
}

/** One frame of a filmstrip, as large as fits a box of 16 by 9. */
function Frame({
  strip,
  url,
  at,
}: {
  strip: Filmstrip;
  url: string;
  at: number;
}) {
  const index = Math.min(
    strip.count - 1,
    Math.max(0, Math.floor(at / strip.interval)),
  );
  const shape = strip.tile_width / strip.tile_height / (16 / 9);
  return (
    <div
      className="m-auto"
      style={{
        width: `${Math.min(1, shape) * 100}%`,
        height: `${Math.min(1, 1 / shape) * 100}%`,
        backgroundImage: `url("${url}")`,
        backgroundSize: `${strip.count * 100}% 100%`,
        backgroundPosition: `${strip.count > 1 ? (index / (strip.count - 1)) * 100 : 0}% 0`,
      }}
    />
  );
}

function Picture({
  asset,
  at,
  height,
}: {
  asset: Asset;
  at: number | null;
  height: number;
}) {
  const media = useStore(video, (open) => open!.media);
  const [strip, setStrip] = useState<Filmstrip | null>(null);
  const [broken, setBroken] = useState(false);
  const scrubbed = at !== null;

  useEffect(() => {
    if (scrubbed) {
      let wanted = true;
      const load = async () => {
        const made = await filmstripOf(asset);
        if (made) {
          // Drawn only once it is there, or the picture would go blank for a moment.
          const image = new Image();
          image.src = cacheUrl(media, made.file);
          await image.decode().catch(() => {});
        }
        if (wanted) {
          setStrip(made);
        }
      };
      void load();
      return () => {
        wanted = false;
      };
    }
  }, [scrubbed, asset, media]);

  if (broken || (asset.kind === "video" && asset.width === null)) {
    return (
      <div className="grid size-full place-items-center bg-pastel-stone text-on-pastel">
        <Icon name="warning" />
      </div>
    );
  }
  if (at !== null && strip) {
    return <Frame strip={strip} url={cacheUrl(media, strip.file)} at={at} />;
  }
  const moment =
    asset.kind === "video"
      ? Math.min(POSTER_SECONDS, (asset.duration ?? 0) / 4)
      : 0;
  return (
    <img
      src={thumbUrl(media, asset, { at: Number(moment.toFixed(2)), height })}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setBroken(true)}
      className="size-full object-contain"
    />
  );
}

/**
 * A small picture of a file: a frame, the picture itself, or how loud it is over time, over a bar of the parts that
 * the timeline plays. Moving across a video goes through it.
 */
export function Thumb({
  asset,
  uses,
  at,
  onScrub,
  height = 96,
  className,
}: {
  asset: Asset;
  uses: Use[];
  /** The moment that shows as the pointer goes across; null while it does not. */
  at: number | null;
  onScrub: (at: number | null) => void;
  height?: number;
  className?: string;
}) {
  const duration = asset.duration ?? 0;
  const scrubs = asset.kind === "video" && duration > 0;
  const scrub = (event: PointerEvent<HTMLElement>) => {
    if (scrubs && event.pointerType !== "touch" && event.buttons === 0) {
      const { left, width } = event.currentTarget.getBoundingClientRect();
      const part = Math.min(1, Math.max(0, (event.clientX - left) / width));
      onScrub(part * duration);
    }
  };
  return (
    <span
      data-thumb
      onPointerMove={scrub}
      onPointerLeave={() => onScrub(null)}
      className={cn("flex shrink-0 flex-col gap-0.5", className)}
    >
      <span
        className="relative flex aspect-video w-full overflow-hidden bg-canvas"
        style={asset.kind === "image" ? { background: CHECKER } : undefined}
      >
        {asset.kind === "audio" ? (
          <Waveform asset={asset} />
        ) : asset.kind === "other" ? (
          <span className="grid size-full place-items-center overflow-hidden bg-pastel-stone text-caption text-on-pastel uppercase">
            {splitName(asset.path)[1].slice(1, 6) || <Icon name="file" />}
          </span>
        ) : (
          <Picture
            // One that was replaced on disk is tried again.
            key={asset.modified}
            asset={asset}
            at={at}
            height={height}
          />
        )}
        {at !== null && (
          <span
            aria-hidden
            className="absolute inset-y-0 w-px bg-accent"
            style={{ left: `${(at / duration) * 100}%` }}
          />
        )}
      </span>
      <span aria-hidden className="relative h-0.5 w-full">
        {usedParts(uses, asset.duration).map(([from, to]) => (
          <span
            key={from}
            className="absolute inset-y-0 min-w-0.5 bg-accent-ink"
            style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
          />
        ))}
      </span>
    </span>
  );
}
