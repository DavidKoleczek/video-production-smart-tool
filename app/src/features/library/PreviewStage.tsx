import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import type { VideoDocument } from "@/connection/api";
import { useComponents } from "@/features/library/components";
import { lengthOfReel } from "@/features/library/samples";
import { video } from "@/features/video/video";
import { useStore } from "@/lib/store";
import type { FromStage, StageProblem, ToStage } from "@/stage/protocol";

// How long a component has to get ready before the others show without it.
const LATE_MS = 1500;
// Far under a frame, so what is drawn is the same, and an answer says which of the things shown it is about.
const APART = 1e-6;

/**
 * The page that draws videos, with a small document of the library's own in it. It is the same page and the same code
 * the video is drawn by, so what shows is what a component does.
 */
export function PreviewStage({
  document,
  name,
  plays = false,
  onDrawn,
  onProblems,
  style,
}: {
  /** What to draw; null for nothing. */
  document: VideoDocument | null;
  /** What it is, for `onDrawn` to say. */
  name: string;
  /** Whether it plays over and over rather than staying at its start. */
  plays?: boolean;
  onDrawn: (name: string) => void;
  onProblems?: (problems: StageProblem[]) => void;
  style: CSSProperties;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const url = useStore(video, (open) => open!.stage);
  const files = useStore(video, (open) => open!.files);
  const { components, code } = useComponents();
  const [ready, setReady] = useState(false);
  const count = useRef(0);

  const send = (message: ToStage) =>
    frame.current?.contentWindow?.postMessage(message, new URL(url).origin);
  const ask = () => {
    count.current += 1;
    send({ type: "seek", time: count.current * APART });
  };

  const take = useEffectEvent((message: FromStage) => {
    if (message.type === "ready") {
      setReady(true);
    } else if (message.type === "problems") {
      onProblems?.(message.problems);
    } else if (
      message.type === "drawn" &&
      message.time === count.current * APART &&
      document
    ) {
      if (plays) {
        send({
          type: "play",
          from: 0,
          rate: 1,
          until: null,
          loop: { from: 0, to: lengthOfReel(document) },
          silent: true,
        });
      }
      onDrawn(name);
    }
  });
  useEffect(() => {
    const listen = (event: MessageEvent<FromStage>) => {
      if (
        event.source === frame.current?.contentWindow &&
        event.origin === new URL(url).origin
      ) {
        take(event.data);
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [url]);

  const show = useEffectEvent(() => {
    if (!document) {
      send({ type: "pause" });
      return;
    }
    send({
      type: "show",
      document,
      sequence: document.main,
      components: [...components.values()],
      files,
      code,
    });
    ask();
  });
  const giveUpWaiting = useEffectEvent(() => {
    // Asked for anew, it draws what is there of it.
    ask();
    onDrawn(name);
  });
  useEffect(() => {
    if (!ready) {
      return;
    }
    show();
    const late = setTimeout(giveUpWaiting, LATE_MS);
    return () => clearTimeout(late);
  }, [ready, document, components, code, files]);

  return (
    <iframe
      ref={frame}
      title="Preview"
      src={url}
      tabIndex={-1}
      aria-hidden
      // The stage has no color scheme of its own, and a browser backs a frame of another scheme with a solid color.
      className="pointer-events-none absolute max-w-none border-0 scheme-light"
      style={style}
    />
  );
}
