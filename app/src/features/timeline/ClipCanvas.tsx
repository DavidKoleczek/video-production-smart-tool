import { useLayoutEffect, useRef } from "react";

import type { Asset, Clip } from "@/connection/api";
import { drawClip, type Drawing } from "@/features/timeline/drawing";
import { usePeaks, useStrip } from "@/features/timeline/media";
import { STRIP } from "@/features/timeline/zones";
import { blankContext } from "@/lib/canvas";
import { speedOf } from "@/timeline/edits";

/**
 * A clip's picture and sound, drawn from `from` to `to` in pixels from its start. Either may be outside the clip, for
 * the part of its file that it leaves out.
 */
export function ClipCanvas({
  clip,
  asset,
  scale,
  from,
  to,
  height,
  sound,
  isMirrored,
  hasLine = false,
  isOff = false,
}: {
  clip: Clip;
  asset: Asset | null;
  scale: number;
  from: number;
  to: number;
  /** Of what is under the clip's name. */
  height: number;
  /** Where its sound is, from the clip's top. */
  sound: { top: number; height: number } | null;
  isMirrored: boolean;
  hasLine?: boolean;
  isOff?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strip = useStrip(!isMirrored && asset?.kind !== "audio" ? asset : null);
  const peaks = usePeaks(sound && asset?.has_audio ? asset : null);
  const width = Math.max(0, Math.ceil(to - from));

  useLayoutEffect(() => {
    if (!canvas.current || width === 0 || height <= 0) {
      return;
    }
    const context = blankContext(canvas.current, { width, height });
    const { content } = clip;
    const speed = speedOf(clip);
    const drawing: Drawing = {
      clip,
      scale,
      from,
      to: from + width,
      height,
      slice: {
        source: content.source_in,
        perPixel: speed / scale,
        loop:
          content.type === "media" && content.loop
            ? (asset?.duration ?? null)
            : null,
      },
      strip,
      peaks,
      sound: sound && { top: sound.top - STRIP, height: sound.height },
      isMirrored,
      hasLine,
      isOff,
      ink: getComputedStyle(canvas.current).color,
    };
    context.translate(-from, 0);
    drawClip(context, drawing);
  });

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none absolute"
      style={{ left: from, top: STRIP, width, height: Math.max(0, height) }}
    />
  );
}
