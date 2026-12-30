import { useEffect, useRef, type PointerEvent } from "react";

import { editor, playhead, useSequence } from "@/features/editor/editor";
import { scrub, type Scrub } from "@/features/timeline/marking";
import { useStore } from "@/lib/store";
import { lengthOf } from "@/timeline/time";

const share = (time: number, from: number, to: number) =>
  `${Math.min(1, Math.max(0, (time - from) / (to - from))) * 100}%`;

/** Where playback is in what plays of the video, to drag. For where no timeline shows it. */
export function TimeBar() {
  const cut = useStore(editor, (state) => state.cut);
  const length = lengthOf(useSequence());
  const from = cut?.from ?? 0;
  const to = cut?.to ?? length;
  const bar = useRef<HTMLDivElement>(null);
  const played = useRef<HTMLDivElement>(null);
  const held = useRef<Scrub | null>(null);

  // Moved in the page rather than rendered, since it goes on with every frame that plays.
  useEffect(() => {
    const move = () => {
      if (played.current) {
        played.current.style.width = share(playhead.get(), from, to);
      }
    };
    move();
    return playhead.subscribe(move);
  }, [from, to]);

  if (length === 0) {
    return null;
  }
  const go = (event: PointerEvent) => {
    const { left, width } = bar.current!.getBoundingClientRect();
    const along = Math.min(1, Math.max(0, (event.clientX - left) / width));
    held.current?.to(from + along * (to - from));
  };
  const letGo = () => {
    held.current?.drop();
    held.current = null;
  };
  return (
    <div
      ref={bar}
      role="group"
      aria-label="Time"
      onPointerDown={(event) => {
        if (event.button === 0) {
          event.currentTarget.setPointerCapture(event.pointerId);
          held.current = scrub();
          go(event);
        }
      }}
      onPointerMove={go}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
      className="relative mx-3 h-6 shrink-0 touch-none @max-md:mx-2"
    >
      <div className="absolute inset-x-0 bottom-1 h-1 bg-line-control">
        <div ref={played} className="relative h-full bg-accent-ink">
          <span className="absolute -top-1 -right-0.5 h-3 w-1 bg-ink" />
        </div>
      </div>
    </div>
  );
}
