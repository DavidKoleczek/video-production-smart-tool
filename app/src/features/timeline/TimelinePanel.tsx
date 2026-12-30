import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";

import { ContextMenu, ContextMenuTrigger } from "@/components/ui/menu";
import { takeDrops } from "@/features/timeline/dropping";
import { Bubble } from "@/features/timeline/Bubble";
import { Headers } from "@/features/timeline/Headers";
import { Lanes } from "@/features/timeline/Lanes";
import { Lines } from "@/features/timeline/Lines";
import { Markers } from "@/features/timeline/Markers";
import { TimelineMenu } from "@/features/timeline/Menus";
import { targetOf, type MenuTarget } from "@/features/timeline/target";
import { atOf, attachSurface } from "@/features/timeline/pointer";
import {
  hoverLanes,
  leaveLanes,
  openAt,
  pressLanes,
} from "@/features/timeline/pressing";
import { Ruler } from "@/features/timeline/Ruler";
import { AlongBar, UprightBar } from "@/features/timeline/Scrollbars";
import {
  layout,
  scrollTo,
  setWidth,
  shown,
  stopFollowing,
  view,
  zoomBy,
} from "@/features/timeline/state";
import { Toolbar } from "@/features/timeline/Toolbar";
import { wheelFactor } from "@/features/timeline/zooming";
import { editor } from "@/features/editor/editor";
import { hasControl } from "@/lib/keys";
import { useSize } from "@/lib/canvas";
import { useStore } from "@/lib/store";

const LINE_PIXELS = 16;

/**
 * Have a press on the timeline take the focus from a field, which keeps what was typed there, without putting it on
 * what was pressed: the next key would draw the ring of the focus around that, though the person works by pointer.
 */
function keepFocusAway(event: MouseEvent) {
  if (
    event.target instanceof Element &&
    event.target.closest("button, input") === null
  ) {
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }
}

/** The timeline: its tools, the time along the top, and every track with what is on it. */
export function TimelinePanel() {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const { width } = useSize(lanes);
  const { height } = useStore(layout);
  const hasMarkers = useStore(
    shown,
    ({ sequence }) => Object.keys(sequence.markers).length > 0,
  );
  const [target, setTarget] = useState<MenuTarget | null>(null);

  // Before anything is painted, so nothing shows at a scale of its own for a frame.
  useLayoutEffect(() => setWidth(width), [width]);

  useEffect(() => {
    const surface = {
      root: root.current!,
      scroller: scroller.current!,
      lanes: lanes.current!,
    };
    attachSurface(surface);
    const letDrops = takeDrops(surface.root);

    // Listened to by hand, since React's own listener cannot keep the browser from zooming the page.
    const onWheel = (event: WheelEvent) => {
      const unit = event.deltaMode === 0 ? 1 : LINE_PIXELS;
      const { left, width: page } = surface.lanes.getBoundingClientRect();
      if (hasControl(event) || event.ctrlKey) {
        event.preventDefault();
        const anchor = Math.max(0, Math.min(page, event.clientX - left));
        zoomBy(wheelFactor(event.deltaY * unit), anchor);
        return;
      }
      const isAlong =
        event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const { scrollHeight, clientHeight } = surface.scroller;
      const isOverRows =
        event.target instanceof Node && surface.scroller.contains(event.target);
      if (!isAlong && scrollHeight > clientHeight && isOverRows) {
        return;
      }
      event.preventDefault();
      if (editor.get().zoom === null) {
        return;
      }
      const by = (isAlong ? event.deltaX || event.deltaY : event.deltaY) * unit;
      stopFollowing();
      const { from, scale } = view.get();
      scrollTo(from + by / scale);
    };
    surface.root.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      surface.root.removeEventListener("wheel", onWheel);
      letDrops();
      attachSurface(null);
    };
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col select-none">
      <Toolbar />
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <div
              ref={root}
              onContextMenuCapture={(event) =>
                setTarget(targetOf(event.nativeEvent, atOf(event.nativeEvent)))
              }
              onMouseDown={keepFocusAway}
              className="relative flex min-h-0 flex-1 flex-col"
            />
          }
        >
          <div className="flex shrink-0">
            <div className="w-40 shrink-0 border-r border-b border-line" />
            <div className="min-w-0 flex-1">
              <Ruler />
              {hasMarkers && <Markers />}
            </div>
            <div className="w-2.5 shrink-0 border-b border-l border-line" />
          </div>
          <div className="flex min-h-0 flex-1">
            <div
              ref={scroller}
              className="flex min-h-0 min-w-0 flex-1 scrollbar-none overflow-x-hidden overflow-y-auto"
            >
              <div
                className="relative min-h-full w-40 shrink-0 border-r border-line"
                style={{ height }}
              >
                <Headers />
              </div>
              <div
                ref={lanes}
                role="group"
                aria-label="Clips"
                onPointerDown={(event) => {
                  if (event.button === 0) {
                    pressLanes(event.nativeEvent);
                  }
                }}
                onPointerMove={(event) => hoverLanes(event.nativeEvent)}
                onPointerLeave={leaveLanes}
                onDoubleClick={(event) => openAt(atOf(event.nativeEvent))}
                className="relative min-h-full min-w-0 flex-1 touch-none overflow-clip"
                style={{ height }}
              >
                <Lanes />
              </div>
            </div>
            <div className="relative w-2.5 shrink-0 border-l border-line">
              <UprightBar scroller={scroller} />
            </div>
          </div>
          <div className="flex shrink-0">
            <div className="w-40 shrink-0 border-t border-r border-line" />
            <div className="min-w-0 flex-1">
              <AlongBar />
            </div>
            <div className="w-2.5 shrink-0 border-t border-l border-line" />
          </div>
          <div className="pointer-events-none absolute top-0 right-2.5 bottom-2.5 left-40">
            <Lines />
          </div>
          <Bubble />
        </ContextMenuTrigger>
        <TimelineMenu target={target} />
      </ContextMenu>
    </div>
  );
}
