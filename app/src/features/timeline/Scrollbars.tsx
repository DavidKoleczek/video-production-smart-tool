import { useEffect, useState, type PointerEvent, type RefObject } from "react";

import {
  scrollTo,
  shown,
  stopFollowing,
  view,
} from "@/features/timeline/state";
import { useStore } from "@/lib/store";
import { lengthOf } from "@/timeline/time";

const LEAST_THUMB = 24;

/** Follow the pointer along a bar, telling how far it is from where it was pressed. */
function drag(
  event: PointerEvent,
  move: (by: { x: number; y: number }) => void,
) {
  const element = event.currentTarget;
  const { clientX, clientY, pointerId } = event;
  element.setPointerCapture(pointerId);
  const onMove = (moving: Event) => {
    const { clientX: x, clientY: y } = moving as unknown as PointerEvent;
    move({ x: x - clientX, y: y - clientY });
  };
  const end = () => {
    element.removeEventListener("pointermove", onMove);
    element.removeEventListener("pointerup", end);
    element.removeEventListener("pointercancel", end);
  };
  element.addEventListener("pointermove", onMove);
  element.addEventListener("pointerup", end);
  element.addEventListener("pointercancel", end);
}

const THUMB =
  "absolute rounded-sm bg-line-control opacity-50 hover:opacity-90 active:opacity-90";

/** Along the bottom, for how much of the video is in view, and which part. */
export function AlongBar() {
  const { width, scale, from } = useStore(view);
  const length = useStore(shown, ({ sequence }) => lengthOf(sequence));
  const page = width / scale;
  // Up to where the view can go, which is until the end is at its middle.
  const total = Math.max(length + page / 2, from + page);
  const isWhole = from === 0 && page >= length;
  const size = Math.max(LEAST_THUMB, (page / total) * width);
  const perPixel = (total - page) / Math.max(1, width - size);

  return (
    <div
      aria-hidden
      className="relative h-2.5 border-t border-line bg-panel"
      onPointerDown={(event) => {
        if (isWhole || event.button !== 0) {
          return;
        }
        const box = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - box.left;
        const thumb = from / perPixel;
        stopFollowing();
        let start = from;
        // A press beside the thumb brings it there first.
        if (x < thumb || x > thumb + size) {
          start = Math.max(0, (x - size / 2) * perPixel);
          scrollTo(start);
        }
        drag(event, ({ x: by }) => scrollTo(start + by * perPixel));
      }}
    >
      {!isWhole && width > 0 && (
        <span
          className={`${THUMB} inset-y-0.75`}
          style={{ left: from / perPixel, width: size }}
        />
      )}
    </div>
  );
}

/** Beside the rows, once there are more than fit. */
export function UprightBar({
  scroller,
}: {
  scroller: RefObject<HTMLElement | null>;
}) {
  const [{ top, height, total }, setPlace] = useState({
    top: 0,
    height: 0,
    total: 0,
  });

  useEffect(() => {
    const element = scroller.current!;
    const read = () =>
      setPlace({
        top: element.scrollTop,
        height: element.clientHeight,
        total: element.scrollHeight,
      });
    read();
    element.addEventListener("scroll", read, { passive: true });
    const observer = new ResizeObserver(read);
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => {
      element.removeEventListener("scroll", read);
      observer.disconnect();
    };
  }, [scroller]);

  if (total <= height) {
    return null;
  }
  const size = Math.max(LEAST_THUMB, (height / total) * height);
  const perPixel = (total - height) / Math.max(1, height - size);
  return (
    <div
      aria-hidden
      className="absolute inset-0"
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        const element = scroller.current!;
        const start = element.scrollTop;
        drag(event, ({ y }) => {
          element.scrollTop = start + y * perPixel;
        });
      }}
    >
      <span
        className={`${THUMB} inset-x-0.75`}
        style={{ top: top / perPixel, height: size }}
      />
    </div>
  );
}
