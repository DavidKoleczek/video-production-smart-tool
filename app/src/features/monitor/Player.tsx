import { useEffect, useRef, useState } from "react";

import { APART_MS } from "@/features/monitor/view";
import { attachStage, openings } from "@/features/stage/stage";
import { video } from "@/features/video/video";
import { useStore } from "@/lib/store";

/** The page that draws the video, made anew each time it is opened again. */
export function Player() {
  const url = useStore(video, (open) => open!.stage);
  const opening = useStore(openings);
  const [opened, setOpened] = useState(opening);
  const player = useRef<HTMLIFrameElement>(null);
  const isOpen = opened === opening;

  useEffect(() => {
    if (isOpen) {
      return attachStage(player.current!, url);
    }
    const timer = setTimeout(() => setOpened(opening), APART_MS);
    return () => clearTimeout(timer);
  }, [url, isOpen, opening]);

  return (
    isOpen && (
      <iframe
        ref={player}
        title="Video"
        src={url}
        allow="autoplay"
        tabIndex={-1}
        // The stage has no color scheme of its own, and a browser backs a frame of another scheme with a solid color.
        className="size-full border-0 scheme-light"
      />
    )
  );
}
