import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Dimension } from "@/components/ui/dimension";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { choose, folderHere } from "@/features/assets/browse";
import { TOP } from "@/features/assets/tree";
import { useSequence } from "@/features/editor/editor";
import { expanded, leftPane, openPane } from "@/features/editor/ui";
import { marking } from "@/features/feedback/marks";
import { Handles } from "@/features/monitor/Handles";
import { MarkNote } from "@/features/monitor/MarkNote";
import { Marks } from "@/features/monitor/Marks";
import { Player } from "@/features/monitor/Player";
import {
  changeView,
  view,
  type FrameBox,
  type Zoom,
} from "@/features/monitor/view";
import { stage, togglePlaying } from "@/features/stage/stage";
import { useDocument } from "@/features/video/video";
import { Waiting } from "@/features/monitor/Waiting";
import { useVersions } from "@/features/versions/versions";
import { shortVersion } from "@/features/versions/words";
import { useSize, type Size } from "@/lib/canvas";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// Around the frame, with room above it for its size and below it for the handle that turns a clip.
const ROOM = { side: 26, top: 34, bottom: 30 };
const NO_ROOM = { side: 0, top: 0, bottom: 0 };

/** Where the frame goes in a view of `size`, and how large what scrolls under it is. */
function layOut(
  canvas: Size,
  size: Size,
  zoom: Zoom,
  full: boolean,
): { frame: FrameBox; area: Size } {
  const { side, top, bottom } = full ? NO_ROOM : ROOM;
  const fit = Math.min(
    (size.width - 2 * side) / canvas.width,
    (size.height - top - bottom) / canvas.height,
  );
  const wanted = zoom === "fit" || full ? fit : zoom / window.devicePixelRatio;
  const scale = Math.max(0.01, wanted);
  const width = Math.round(canvas.width * scale);
  const height = Math.round(canvas.height * scale);
  const area = {
    width: Math.max(size.width, width + 2 * side),
    height: Math.max(size.height, height + top + bottom),
  };
  return {
    frame: {
      left: Math.round((area.width - width) / 2),
      top: Math.round(top + (area.height - top - bottom - height) / 2),
      width,
      height,
      scale,
    },
    area,
  };
}

/** The video as it shows, in a frame that fits or scrolls, with what the editor draws over it. */
export function Frame() {
  const { canvas } = useDocument();
  const { zoom } = useStore(view);
  const isMarking = useStore(marking, (state) => state.active);
  const ready = useStore(stage, (state) => state.ready);
  const stuck = useStore(stage, (state) => state.stuck);
  const { comparing } = useVersions();
  const isEmpty = Object.keys(useSequence().clips).length === 0;
  const root = useRef<HTMLDivElement>(null);
  const full = useStore(expanded);
  const size = useSize(root);
  const [scrolled, setScrolled] = useState({ x: 0, y: 0 });
  const { frame, area } = layOut(canvas, size, zoom, full);
  const { scale } = frame;

  useEffect(() => changeView({ scale }), [scale]);

  // A frame larger than the view starts from its middle.
  useLayoutEffect(() => {
    const element = root.current!;
    element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
    element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
  }, [zoom, full]);

  const { left, top, width, height } = frame;
  const showsVersion = comparing?.showing === "version";
  // Marks are on the video as it is now, not on the version it is compared with.
  const showsMarks = !full && !showsVersion;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div
        ref={root}
        onClick={full ? togglePlaying : undefined}
        onScroll={({ currentTarget: { scrollLeft: x, scrollTop: y } }) =>
          setScrolled({ x, y })
        }
        className="relative min-w-0 flex-1 overflow-auto bg-canvas"
        style={full ? { background: "black" } : undefined}
      >
        <div className="relative overflow-hidden" style={area}>
          {!full && (
            <>
              <div
                className="pointer-events-none absolute"
                style={{ left, top: top - 24, width }}
              >
                <Dimension tone="control">
                  {canvas.width} × {canvas.height}
                </Dimension>
              </div>
            </>
          )}
          <div
            className={cn(
              "pointer-events-none absolute",
              !full && "ring-1 ring-ink/20",
            )}
            // Until there is a picture; after that it would show as a line where the frame ends between two pixels.
            style={{
              left,
              top,
              width,
              height,
              background: ready ? undefined : canvas.background,
            }}
          >
            <Player />
          </div>
          {!full && !isEmpty && !showsVersion && !stuck && (
            <Handles
              frame={frame}
              area={area}
              scrolled={() => ({
                x: root.current!.scrollLeft,
                y: root.current!.scrollTop,
              })}
              scroll={({ x, y }) => root.current!.scrollTo(x, y)}
            />
          )}
          {showsMarks && <Marks frame={frame} area={area} />}
          {!full && comparing && (
            <Tag frame={frame}>
              {showsVersion
                ? `${shortVersion(comparing.version)} · Read-only`
                : "Current"}
            </Tag>
          )}
          {ready && isEmpty && !full && !comparing && !isMarking && (
            <Empty frame={frame} />
          )}
          <Waiting frame={frame} />
        </div>
      </div>
      {showsMarks && <MarkNote frame={frame} size={size} scrolled={scrolled} />}
    </div>
  );
}

/** On the frame's corner, so that what shows is never mistaken for something else. */
function Tag({ frame, children }: { frame: FrameBox; children: ReactNode }) {
  return (
    <span
      className="pointer-events-none absolute bg-accent px-1.5 py-0.5 text-caption font-medium text-on-accent"
      style={{ left: frame.left, top: frame.top }}
    >
      {children}
    </span>
  );
}

function Empty({ frame }: { frame: FrameBox }) {
  const { left, top, width, height } = frame;
  return (
    <div className="absolute grid" style={{ left, top, width, height }}>
      <EmptyState
        tile={<Icon name="film" size={24} />}
        tileClassName="bg-pastel-blue"
        title="Nothing on the timeline yet"
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="secondary"
              onClick={() => void choose(false, folderHere(TOP))}
            >
              Import files
            </Button>
            <Button
              onClick={() => {
                leftPane.set("library");
                openPane("files");
              }}
            >
              Open the library
            </Button>
          </div>
        }
        className="overflow-hidden"
      />
    </div>
  );
}
