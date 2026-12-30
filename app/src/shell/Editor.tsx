import { useEffect, useRef, useState, type ReactNode } from "react";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Splitter } from "@/components/ui/splitter";
import { editor } from "@/features/editor/editor";
import { expanded, historyOpen } from "@/features/editor/ui";
import { Inspector } from "@/features/inspector/Inspector";
import { LeftPane } from "@/features/library/LeftPane";
import { Monitor } from "@/features/monitor/Monitor";
import { OverviewWorkspace } from "@/features/plan/OverviewWorkspace";
import { PlanWorkspace } from "@/features/plan/PlanWorkspace";
import { useWorkspaceMode } from "@/features/plan/store";
import {
  settingsNow,
  updateSettings,
  useSettings,
} from "@/features/settings/settings";
import { TimelinePanel } from "@/features/timeline/TimelinePanel";
import { CompareBar } from "@/features/versions/CompareBar";
import { useSize } from "@/lib/canvas";
import { useStore } from "@/lib/store";
import { RightPane } from "@/shell/RightPane";
import { ShortcutsDialog } from "@/shell/ShortcutsDialog";
import { StatusBar } from "@/shell/StatusBar";
import { TopBar } from "@/shell/TopBar";

type Name = "files" | "chat" | "inspector" | "timeline";

const TIMELINE_SHARE = 0.42;
const PANES: Record<Name, { usual: number; least: number; label: string }> = {
  files: { usual: 264, least: 232, label: "Files" },
  chat: { usual: 340, least: 280, label: "Chat" },
  inspector: { usual: 288, least: 232, label: "Inspector" },
  // Room for a handful of tracks, in a window that has it.
  timeline: {
    usual: Math.round(
      Math.max(280, Math.min(480, window.innerHeight * TIMELINE_SHARE)),
    ),
    least: 160,
    label: "Timeline",
  },
};
// What the middle keeps however far the panes beside it are dragged out.
const MIDDLE_LEAST = 420;
const MONITOR_LEAST = { width: 260, height: 180 };
// Room for a picture and its sound, which leaves the rest to an expanded monitor.
const TIMELINE_UNDER_EXPANDED = 220;

function useResizing(name: Name) {
  const { settings } = useSettings();
  const { usual, least, label } = PANES[name];
  const set = (size: number | null) =>
    updateSettings((current) => ({
      ...current,
      [name]: { ...current[name], size },
    }));
  return {
    open: settings[name].open,
    size: Math.max(least, settings[name].size ?? usual),
    least,
    label: `Resize ${label}`,
    onResize: set,
    onReset: () => set(null),
  };
}

/** The files and the library, the inspector and the monitor over the timeline, and the chat. */
export function Editor() {
  const root = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const inner = useSize(middle);
  const files = useResizing("files");
  const chat = useResizing("chat");
  const isHistoryOpen = useStore(historyOpen);
  const rightOpen = chat.open || isHistoryOpen;
  const mode = useWorkspaceMode();
  const inspector = useResizing("inspector");
  const timeline = useResizing("timeline");
  const isExpanded = useStore(expanded);
  const [underExpanded, setUnderExpanded] = useState(TIMELINE_UNDER_EXPANDED);
  const isFile = useStore(editor, ({ source }) => source !== null);

  // The browser would open a file dropped where nothing takes it, in place of the app.
  useEffect(() => {
    const ignore = (event: DragEvent) => {
      if (!event.defaultPrevented && event.dataTransfer) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "none";
      }
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  // A window with no room for all three starts with the files put away, which `[` brings back.
  const roomy = width === 0 || width >= 1000;
  useEffect(() => {
    if (!roomy && settingsNow().files.open && settingsNow().chat.open) {
      updateSettings((current) => ({
        ...current,
        files: { ...current.files, open: false },
      }));
    }
  }, [roomy]);

  const beside = (other: { open: boolean; size: number }) =>
    Math.max(200, width - MIDDLE_LEAST - (other.open ? other.size : 0));
  const filesSize = Math.min(
    files.size,
    beside({ open: rightOpen, size: chat.size }),
  );
  const chatSize = Math.min(chat.size, beside(files));
  const timelineMost = Math.max(160, inner.height - MONITOR_LEAST.height);
  const inspectorMost = Math.max(200, inner.width - MONITOR_LEAST.width);
  const inspectorSize = Math.min(inspector.size, inspectorMost);
  const under = isExpanded
    ? {
        ...timeline,
        size: underExpanded,
        onResize: setUnderExpanded,
        onReset: () => setUnderExpanded(TIMELINE_UNDER_EXPANDED),
      }
    : timeline;

  return (
    <div
      ref={root}
      className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink"
    >
      <Around>
        <TopBar />
      </Around>
      <main className="flex min-h-0 flex-1">
        {files.open && (
          <Around>
            <Part what="This pane" style={{ width: filesSize }}>
              <LeftPane />
            </Part>
            <Splitter
              {...files}
              edge="right"
              size={filesSize}
              most={beside({ open: rightOpen, size: chat.size })}
            />
          </Around>
        )}
        <div ref={middle} className="flex min-w-0 flex-1 flex-col">
          {mode === "overview" ? (
            <ErrorBoundary what="Overview" className="m-3">
              <OverviewWorkspace />
            </ErrorBoundary>
          ) : mode === "plan" ? (
            <ErrorBoundary what="The plan" className="m-3">
              <PlanWorkspace />
            </ErrorBoundary>
          ) : (
            <>
              <div className="flex min-h-0 flex-1">
                {inspector.open && (
                  <Around>
                    <Part what="The inspector" style={{ width: inspectorSize }}>
                      <Inspector />
                    </Part>
                    <Splitter
                      {...inspector}
                      edge="right"
                      size={inspectorSize}
                      most={inspectorMost}
                    />
                  </Around>
                )}
                <Part what="The monitor" className="min-w-0 flex-1">
                  <Monitor />
                </Part>
              </div>
              <CompareBar />
              {/* A file that is expanded has a bar of its own, and is not in the time of this one. */}
              {!(isExpanded && isFile) && (
                <>
                  <Splitter {...under} edge="top" most={timelineMost} />
                  <Part
                    what="The timeline"
                    style={{ height: Math.min(under.size, timelineMost) }}
                  >
                    <TimelinePanel />
                  </Part>
                </>
              )}
            </>
          )}
        </div>
        {rightOpen && (
          <Around>
            <Splitter
              {...chat}
              label={isHistoryOpen ? "Resize Version history" : chat.label}
              edge="left"
              size={chatSize}
              most={beside(files)}
            />
            <Part
              what={isHistoryOpen ? "Version history" : "Chat"}
              style={{ width: chatSize }}
            >
              <RightPane />
            </Part>
          </Around>
        )}
      </main>
      <StatusBar />
      <ShortcutsDialog />
    </div>
  );
}

/** What is out of sight while the monitor is expanded. It stays mounted, so it is as it was left after. */
function Around({ children }: { children: ReactNode }) {
  const isExpanded = useStore(expanded);
  return (
    <div hidden={isExpanded} className="contents">
      {children}
    </div>
  );
}

/** One part of the editor, which can break without taking the others with it. */
function Part({
  what,
  className = "shrink-0",
  style,
  children,
}: {
  what: string;
  className?: string;
  style?: { width?: number; height?: number };
  children: ReactNode;
}) {
  return (
    <section
      style={style}
      className={`flex flex-col overflow-hidden bg-panel ${className}`}
    >
      <ErrorBoundary what={what} className="m-3">
        {children}
      </ErrorBoundary>
    </section>
  );
}
