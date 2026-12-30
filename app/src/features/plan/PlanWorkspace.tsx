import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from "react";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Splitter } from "@/components/ui/splitter";
import { Tooltip } from "@/components/ui/tooltip";
import { useAssets } from "@/features/assets/assets";
import { editor, useSequence } from "@/features/editor/editor";
import { expanded } from "@/features/editor/ui";
import { Monitor } from "@/features/monitor/Monitor";
import { useVersions } from "@/features/versions/versions";
import { useSize } from "@/lib/canvas";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  addAssetEntry,
  addSection,
  addTextCue,
  computeTimings,
  duplicateSection,
  formatClock,
  moveSection,
  removeAssetEntry,
  removeSection,
  removeTextCue,
  resolveExistingSectionVideo,
  updateAssetEntry,
  updateSection,
  updateTextCue,
} from "./plan";
import { PlanComparison } from "./PlanComparison";
import { SectionCard } from "./SectionCard";
import {
  closePlanPreview,
  discussSectionInChat,
  editPlan,
  openAssetInViewer,
  OUTLINE_WIDTH_MIN,
  planOutlineWidth,
  planPreviewLayout,
  planPreviewOpen,
  planPreviewRatios,
  playSectionAt,
  resetPlanOutlineWidth,
  resetPlanPreviewRatio,
  selectedSectionId,
  setPlanOutlineWidth,
  setPlanPreviewLayout,
  setPlanPreviewRatio,
  startPlan,
  usePlan,
  type PlanPreviewLayout,
} from "./store";
import { UpdateButton } from "./UpdateButton";

const SECTION_DRAG_TYPE = "application/x-video-production-plan-section";

const PREVIEW_MIN = { side: 260, top: 180 } as const;
const PLAN_MIN = { side: 320, top: 220 } as const;
const OUTLINE_MAX = 400;

function OutlineRenameInput({
  inputRef,
  initialValue,
  onCommit,
  onCancel,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  initialValue: string;
  onCommit: (next: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const settled = useRef(false);

  useEffect(() => {
    const focus = () => {
      const element = inputRef.current;
      if (element && document.activeElement !== element) {
        element.focus();
        element.select();
      }
    };
    focus();
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, [inputRef]);

  const finish = (keep: boolean) => {
    if (settled.current) {
      return;
    }
    settled.current = true;
    if (keep) {
      onCommit(value);
    } else {
      onCancel();
    }
  };

  return (
    <input
      ref={inputRef}
      aria-label="Rename section"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      className="h-5.5 min-w-0 flex-1 rounded-[2px] border border-ink bg-panel px-1.5 text-body font-medium text-ink outline-none select-text"
    />
  );
}

/**
 * Editorial section-based plan workspace: crisp 1-4 word sections, estimated length, one-line summaries,
 * responsive 2-column cards on wide displays, timestamped on-screen text, Tiptap transcript and section details,
 * left/right or top/bottom asset viewer split, and a resizable sections outline on the right.
 */
export function PlanWorkspace() {
  const bodyRef = useRef<HTMLDivElement>(null);
  const splitArea = useRef<HTMLDivElement>(null);
  const bodySize = useSize(bodyRef);
  const splitSize = useSize(splitArea);
  const sectionNodes = useRef(new Map<string, HTMLElement>());
  const renameInputRef = useRef<HTMLInputElement>(null);

  const sequence = useSequence();
  const { assets } = useAssets();
  const { plan, hasSavedPlan } = usePlan();
  const isExpanded = useStore(expanded);
  const activeSection = useStore(selectedSectionId);
  const previewOpen = useStore(planPreviewOpen);
  const previewLayout = useStore(planPreviewLayout);
  const previewRatios = useStore(planPreviewRatios);
  const outlineWidth = useStore(planOutlineWidth);
  const source = useStore(editor, (state) => state.source);
  const isComparing = useVersions().comparing !== null;
  // The sections that were in view in the comparison, to go on from there after.
  const compared = useRef<string[]>([]);

  const [outlineOpen, setOutlineOpen] = useState(true);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const timings = computeTimings(plan);
  const hasClips = Object.keys(sequence.clips).length > 0;

  // Opening a file from the left Files pane or Chat pops open the viewer in Plan mode;
  // backing out of a file when no timeline clips exist closes the empty viewer cleanly.
  const prevSource = useRef<string | null>(source);
  useEffect(() => {
    if (source !== null && source !== prevSource.current) {
      planPreviewOpen.set(true);
    } else if (source === null && prevSource.current !== null && !hasClips) {
      planPreviewOpen.set(false);
    }
    prevSource.current = source;
  }, [source, hasClips]);

  useEffect(() => {
    if (isComparing) {
      return;
    }
    const section = compared.current
      .map((id) => sectionNodes.current.get(id))
      .find((node) => node !== undefined);
    section?.scrollIntoView({ block: "start" });
    compared.current = [];
  }, [isComparing]);

  // Two plans take all the room there is, but for a file that is asked for.
  const viewerOpen = previewOpen && (!isComparing || source !== null);
  const hasRoomForOutline =
    bodySize.width === 0 ||
    bodySize.width >= (viewerOpen && previewLayout === "side" ? 920 : 680);
  const showOutlineRail =
    hasSavedPlan &&
    outlineOpen &&
    plan.sections.length > 0 &&
    hasRoomForOutline &&
    !isExpanded &&
    !isComparing;

  const outlineMost =
    bodySize.width > 0
      ? Math.max(
          OUTLINE_WIDTH_MIN,
          Math.min(OUTLINE_MAX, bodySize.width - PLAN_MIN.side - 60),
        )
      : OUTLINE_MAX;
  const outlinePx = Math.max(
    OUTLINE_WIDTH_MIN,
    Math.min(outlineMost, outlineWidth),
  );

  const axisTotal =
    previewLayout === "side" ? splitSize.width : splitSize.height;
  const minPreview = PREVIEW_MIN[previewLayout];
  const minPlan = PLAN_MIN[previewLayout];
  const previewLeast =
    axisTotal > 0
      ? Math.min(minPreview, Math.floor(axisTotal / 2))
      : minPreview;
  const previewMost =
    axisTotal > 0 ? Math.max(previewLeast, axisTotal - minPlan) : minPreview;
  const activeRatio = previewRatios[previewLayout];
  const previewPx =
    axisTotal > 0
      ? Math.round(
          Math.max(
            previewLeast,
            Math.min(previewMost, axisTotal * activeRatio),
          ),
        )
      : minPreview;
  const previewStyle =
    previewLayout === "side"
      ? { width: axisTotal > 0 ? previewPx : "45%" }
      : { height: axisTotal > 0 ? previewPx : "42%" };

  const findInitialPreviewAsset = (): string | null => {
    const selected = plan.sections.find((each) => each.id === activeSection);
    const fromSelected = selected?.assets.find((item) => item.asset)?.asset;
    if (fromSelected) {
      return fromSelected;
    }
    for (const section of plan.sections) {
      const found = section.assets.find((item) => item.asset)?.asset;
      if (found) {
        return found;
      }
    }
    for (const asset of assets.values()) {
      if (asset.kind !== "other") {
        return asset.path;
      }
    }
    return null;
  };

  const openViewer = () => {
    if (!hasClips && source === null) {
      const initialAsset = findInitialPreviewAsset();
      if (initialAsset) {
        openAssetInViewer(initialAsset);
        return;
      }
    }
    planPreviewOpen.set(true);
  };

  const togglePreview = () => {
    if (previewOpen) {
      closePlanPreview();
      return;
    }
    openViewer();
  };

  const openPreviewIn = (layout: PlanPreviewLayout) => {
    setPlanPreviewLayout(layout);
    if (!previewOpen) {
      openViewer();
    }
  };

  const startDrag = (event: DragEvent, sectionId: string) => {
    setDraggingId(sectionId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(SECTION_DRAG_TYPE, sectionId);
  };

  const endDrag = () => {
    setDraggingId(null);
    setDropIndex(null);
  };

  const onDragOverIndex = (event: DragEvent, index: number) => {
    if (!event.dataTransfer.types.includes(SECTION_DRAG_TYPE)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropIndex !== index) {
      setDropIndex(index);
    }
  };

  const onDropIndex = (event: DragEvent, targetIndex: number) => {
    if (!event.dataTransfer.types.includes(SECTION_DRAG_TYPE)) {
      return;
    }
    event.preventDefault();
    const sectionId =
      event.dataTransfer.getData(SECTION_DRAG_TYPE) || draggingId;
    endDrag();
    if (!sectionId) {
      return;
    }
    editPlan("Reorder section", (current) => {
      const from = current.sections.findIndex((each) => each.id === sectionId);
      const adjusted =
        from >= 0 && from < targetIndex ? targetIndex - 1 : targetIndex;
      return moveSection(current, sectionId, adjusted);
    });
  };

  const scrollToSection = (sectionId: string) => {
    selectedSectionId.set(sectionId);
    sectionNodes.current
      .get(sectionId)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addNewSection = (afterId?: string) => {
    editPlan("Add section", (current) => {
      const made = addSection(current, "", afterId);
      selectedSectionId.set(made.sectionId);
      return made.plan;
    });
  };

  const deleteSection = (sectionId: string) => {
    if (plan.sections.length <= 1) {
      return;
    }
    if (renamingId === sectionId) {
      setRenamingId(null);
    }
    editPlan("Delete section", (current) => removeSection(current, sectionId));
  };

  const commitRename = (sectionId: string, nextTitle: string) => {
    setRenamingId(null);
    editPlan("Rename section", (current) =>
      updateSection(current, sectionId, { title: nextTitle.trim() }),
    );
  };

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-canvas">
      <header
        hidden={isExpanded || isComparing}
        className="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-panel px-3"
      >
        <span className="flex-1" />

        <div className="flex shrink-0 items-center gap-1">
          <Tooltip
            content={previewOpen ? "Hide viewer" : "Show asset & video viewer"}
          >
            <Button
              size="sm"
              aria-label="Preview"
              aria-pressed={previewOpen}
              onClick={togglePreview}
            >
              <Icon name="monitor" />
              <span className="hidden @lg:inline">Preview</span>
            </Button>
          </Tooltip>
          <div
            role="group"
            aria-label="Preview split layout"
            className="inline-flex h-6 items-center gap-0.5 rounded-md border border-line bg-field p-0.5"
          >
            <Tooltip content="Split viewer to side">
              <button
                type="button"
                aria-label="Split viewer to side"
                aria-pressed={previewOpen && previewLayout === "side"}
                onClick={() => openPreviewIn("side")}
                className={cn(
                  "grid h-4.5 w-5.5 place-items-center rounded-sm border transition-colors focus-visible:focus-ring focus-visible:outline-none",
                  previewOpen && previewLayout === "side"
                    ? "border-accent-ink bg-accent-soft text-accent-ink"
                    : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                <Icon name="split-side" />
              </button>
            </Tooltip>
            <Tooltip content="Split viewer on top">
              <button
                type="button"
                aria-label="Split viewer on top"
                aria-pressed={previewOpen && previewLayout === "top"}
                onClick={() => openPreviewIn("top")}
                className={cn(
                  "grid h-4.5 w-5.5 place-items-center rounded-sm border transition-colors focus-visible:focus-ring focus-visible:outline-none",
                  previewOpen && previewLayout === "top"
                    ? "border-accent-ink bg-accent-soft text-accent-ink"
                    : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                <Icon name="split-top" />
              </button>
            </Tooltip>
          </div>
        </div>

        {hasSavedPlan && (
          <Button size="sm" variant="secondary" onClick={() => addNewSection()}>
            <Icon name="add" />
            Section
          </Button>
        )}

        {hasSavedPlan && plan.sections.length > 0 && (
          <>
            {hasRoomForOutline ? (
              <Tooltip
                content={outlineOpen ? "Hide sections" : "Show sections"}
              >
                <Button
                  size="sm"
                  aria-pressed={outlineOpen}
                  onClick={() => setOutlineOpen((open) => !open)}
                >
                  <Icon name="list" />
                  Sections
                </Button>
              </Tooltip>
            ) : (
              <Menu>
                <MenuTrigger
                  render={
                    <Button size="sm" variant="secondary" className="max-w-44">
                      <Icon name="list" />
                      <span className="truncate">
                        {plan.sections.find((s) => s.id === activeSection)
                          ?.title || "Sections"}
                      </span>
                      <Icon name="chevron" className="text-ink-muted" />
                    </Button>
                  }
                />
                <MenuContent align="end" className="w-60">
                  {plan.sections.map((section, index) => {
                    const timing = timings.bySection.get(section.id);
                    return (
                      <MenuItem
                        key={section.id}
                        onClick={() => scrollToSection(section.id)}
                      >
                        <span className="shrink-0 mono-annotation text-ink-faint">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {section.title.trim() || `Section ${index + 1}`}
                        </span>
                        {timing?.duration !== null &&
                          timing?.duration !== undefined && (
                            <span className="shrink-0 mono-annotation text-ink-muted">
                              {formatClock(timing.duration)}
                            </span>
                          )}
                      </MenuItem>
                    );
                  })}
                </MenuContent>
              </Menu>
            )}
          </>
        )}

        <UpdateButton />
      </header>

      <div ref={bodyRef} className="flex min-h-0 flex-1">
        {/* Split area keeps Viewer at index 0 in both orientations so switching side/top never remounts playback */}
        <div
          ref={splitArea}
          className={cn(
            "flex min-h-0 min-w-0 flex-1",
            viewerOpen && previewLayout === "top"
              ? "flex-col"
              : "flex-row-reverse",
          )}
        >
          {viewerOpen && (
            <>
              <section
                aria-label="Viewer"
                style={isExpanded ? undefined : previewStyle}
                className={cn(
                  "flex min-h-0 min-w-0 flex-col overflow-hidden bg-panel",
                  isExpanded ? "flex-1" : "shrink-0",
                )}
              >
                {hasClips || source !== null ? (
                  <ErrorBoundary what="The preview" className="m-3">
                    <Monitor
                      hasTimeBar
                      sourceBack={
                        !hasClips
                          ? {
                              label: "Close",
                              icon: "close",
                              onClick: closePlanPreview,
                            }
                          : undefined
                      }
                    />
                  </ErrorBoundary>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col bg-canvas">
                    <header className="flex h-9 shrink-0 items-center justify-end px-2">
                      <Button
                        size="sm"
                        icon
                        aria-label="Close viewer"
                        onClick={closePlanPreview}
                      >
                        <Icon name="close" />
                      </Button>
                    </header>
                    <div className="grid min-h-0 flex-1 place-items-center p-6">
                      <p className="text-body text-ink-muted">
                        Pick an asset to view it here.
                      </p>
                    </div>
                  </div>
                )}
              </section>
              {!isExpanded && (
                <Splitter
                  edge={previewLayout === "top" ? "bottom" : "left"}
                  label="Resize Preview"
                  size={previewPx}
                  least={previewLeast}
                  most={previewMost}
                  onResize={(next) => {
                    if (axisTotal > 0) {
                      setPlanPreviewRatio(previewLayout, next / axisTotal);
                    }
                  }}
                  onReset={() => resetPlanPreviewRatio(previewLayout)}
                />
              )}
            </>
          )}

          {isComparing ? (
            <PlanComparison
              hidden={isExpanded}
              onScrolled={(sections) => {
                compared.current = sections;
              }}
            />
          ) : (
            /* Centered editorial document canvas with floating overlay scrollbar */
            <ScrollArea
              hidden={isExpanded}
              className="flex-1"
              contentClassName="px-6 py-6"
            >
              <div className="mx-auto flex w-full max-w-280 flex-col gap-5 pb-12">
                {!hasSavedPlan ? (
                  <EmptyState
                    tile={<Icon name="details" size={24} />}
                    tileClassName="bg-pastel-lilac"
                    title="No plan yet"
                    className="mx-auto my-10 w-full max-w-130"
                    action={
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                        {hasClips ? (
                          <>
                            <Button
                              size="lg"
                              variant="primary"
                              onClick={() => void startPlan(false)}
                            >
                              <Icon name="film" />
                              Import from timeline
                            </Button>
                            <Button
                              size="lg"
                              variant="secondary"
                              onClick={() => void startPlan(true)}
                            >
                              <Icon name="add" />
                              Start blank
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="lg"
                            variant="primary"
                            onClick={() => void startPlan(true)}
                          >
                            <Icon name="add" />
                            Start blank
                          </Button>
                        )}
                      </div>
                    }
                  />
                ) : (
                  <>
                    {plan.sections.map((section, index) => {
                      const timing = timings.bySection.get(section.id);
                      const existingVideo = resolveExistingSectionVideo(
                        section,
                        timing,
                        sequence,
                        assets,
                      );
                      return (
                        <SectionCard
                          key={section.id}
                          section={section}
                          index={index}
                          total={plan.sections.length}
                          timing={timing}
                          existingVideo={existingVideo}
                          viewingAssetPath={previewOpen ? source : null}
                          isSelected={activeSection === section.id}
                          isDragging={draggingId === section.id}
                          isDropTarget={dropIndex === index}
                          canDelete={plan.sections.length > 1}
                          onSelect={() => selectedSectionId.set(section.id)}
                          onDragStart={(event) => startDrag(event, section.id)}
                          onDragEnd={endDrag}
                          onDragOver={(event) => onDragOverIndex(event, index)}
                          onDrop={(event) => onDropIndex(event, index)}
                          registerRef={(node) => {
                            if (node) {
                              sectionNodes.current.set(section.id, node);
                            } else {
                              sectionNodes.current.delete(section.id);
                            }
                          }}
                          actions={{
                            onPatch: (patch, key = null) =>
                              editPlan(
                                "Edit section",
                                (current) =>
                                  updateSection(current, section.id, patch),
                                key,
                              ),
                            onAddTextCue: () =>
                              editPlan(
                                "Add on-screen text",
                                (current) =>
                                  addTextCue(current, section.id).plan,
                              ),
                            onUpdateTextCue: (cueId, patch) =>
                              editPlan(
                                "Edit on-screen text",
                                (current) =>
                                  updateTextCue(
                                    current,
                                    section.id,
                                    cueId,
                                    patch,
                                  ),
                                `plan:${section.id}:cue:${cueId}`,
                              ),
                            onRemoveTextCue: (cueId) =>
                              editPlan("Remove on-screen text", (current) =>
                                removeTextCue(current, section.id, cueId),
                              ),
                            onAddAsset: (asset = null, description = "") =>
                              editPlan(
                                "Add section asset",
                                (current) =>
                                  addAssetEntry(current, section.id, {
                                    asset,
                                    description,
                                  }).plan,
                              ),
                            onUpdateAsset: (assetId, patch) =>
                              editPlan(
                                "Edit section asset",
                                (current) =>
                                  updateAssetEntry(
                                    current,
                                    section.id,
                                    assetId,
                                    patch,
                                  ),
                                `plan:${section.id}:asset:${assetId}`,
                              ),
                            onRemoveAsset: (assetId) =>
                              editPlan("Remove section asset", (current) =>
                                removeAssetEntry(current, section.id, assetId),
                              ),
                            onOpenAsset: (path) => openAssetInViewer(path),
                            onInsertBelow: () => addNewSection(section.id),
                            onDuplicate: () =>
                              editPlan("Duplicate section", (current) => {
                                const made = duplicateSection(
                                  current,
                                  section.id,
                                );
                                if (made.sectionId) {
                                  selectedSectionId.set(made.sectionId);
                                }
                                return made.plan;
                              }),
                            onMoveUp: () =>
                              editPlan("Move section up", (current) =>
                                moveSection(current, section.id, index - 1),
                              ),
                            onMoveDown: () =>
                              editPlan("Move section down", (current) =>
                                moveSection(current, section.id, index + 1),
                              ),
                            onDelete: () => deleteSection(section.id),
                            onDiscuss: () =>
                              discussSectionInChat(
                                section,
                                index,
                                existingVideo
                                  ? {
                                      start: existingVideo.start,
                                      end: existingVideo.end,
                                    }
                                  : null,
                              ),
                            onPlayAt: (time) => playSectionAt(section.id, time),
                          }}
                        />
                      );
                    })}

                    <div
                      onDragOver={(event) =>
                        onDragOverIndex(event, plan.sections.length)
                      }
                      onDrop={(event) =>
                        onDropIndex(event, plan.sections.length)
                      }
                      className={cn(
                        "flex items-center pt-1",
                        dropIndex === plan.sections.length &&
                          "border-t-2 border-accent-ink",
                      )}
                    >
                      <Button
                        size="md"
                        variant="secondary"
                        onClick={() => addNewSection()}
                      >
                        <Icon name="add" />
                        Add section
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </ScrollArea>
          )}
        </div>

        {/* Resizable sections outline on the right with right-click Rename & Delete */}
        {showOutlineRail && (
          <>
            <Splitter
              edge="left"
              label="Resize Sections"
              size={outlinePx}
              least={OUTLINE_WIDTH_MIN}
              most={outlineMost}
              onResize={setPlanOutlineWidth}
              onReset={resetPlanOutlineWidth}
            />
            <aside
              aria-label="Plan sections"
              style={{ width: outlinePx }}
              className="flex shrink-0 flex-col bg-panel/70"
            >
              <ScrollArea className="flex-1" contentClassName="p-2">
                <nav className="flex flex-col gap-0.5">
                  {plan.sections.map((section, index) => {
                    const timing = timings.bySection.get(section.id);
                    const active = activeSection === section.id;
                    const isRenaming = renamingId === section.id;
                    return (
                      <ContextMenu key={section.id}>
                        <ContextMenuTrigger
                          render={
                            <div
                              draggable={!isRenaming}
                              onDragStart={(event) =>
                                !isRenaming && startDrag(event, section.id)
                              }
                              onDragEnd={endDrag}
                              onDragOver={(event) =>
                                onDragOverIndex(event, index)
                              }
                              onDrop={(event) => onDropIndex(event, index)}
                              className={cn(
                                "group/nav relative flex items-center rounded-sm transition-colors",
                                active
                                  ? "bg-accent-soft text-ink"
                                  : "text-ink-muted hover:bg-hover hover:text-ink",
                                dropIndex === index &&
                                  "before:pointer-events-none before:absolute before:inset-x-1 before:top-0 before:h-0.5 before:bg-accent-ink",
                              )}
                            />
                          }
                        >
                          {isRenaming ? (
                            <div className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1">
                              <span className="shrink-0 mono-annotation text-ink-faint">
                                {String(index + 1).padStart(2, "0")}
                              </span>
                              <OutlineRenameInput
                                inputRef={renameInputRef}
                                initialValue={section.title}
                                onCommit={(next) =>
                                  commitRename(section.id, next)
                                }
                                onCancel={() => setRenamingId(null)}
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => scrollToSection(section.id)}
                              onKeyDown={(event) => {
                                if (event.key === "F2") {
                                  event.preventDefault();
                                  setRenamingId(section.id);
                                }
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-2 py-1.5 text-left focus-visible:focus-ring focus-visible:outline-none"
                            >
                              <span className="shrink-0 mono-annotation text-ink-faint">
                                {String(index + 1).padStart(2, "0")}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-body font-medium">
                                {section.title.trim() || `Section ${index + 1}`}
                              </span>
                              {timing?.duration !== null &&
                                timing?.duration !== undefined && (
                                  <span className="shrink-0 mono-annotation text-ink-faint">
                                    {formatClock(timing.duration)}
                                  </span>
                                )}
                            </button>
                          )}
                        </ContextMenuTrigger>
                        <ContextMenuContent
                          returnFocus={isRenaming ? renameInputRef : undefined}
                        >
                          <MenuItem onClick={() => setRenamingId(section.id)}>
                            <Icon name="rename" className="text-ink-muted" />
                            Rename
                          </MenuItem>
                          <MenuSeparator />
                          <MenuItem
                            disabled={plan.sections.length <= 1}
                            onClick={() => deleteSection(section.id)}
                            className="text-danger"
                          >
                            <Icon name="delete" />
                            Delete
                          </MenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    );
                  })}
                </nav>
              </ScrollArea>
              <div className="border-t border-line p-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => addNewSection()}
                  className="w-full justify-start text-ink-muted hover:text-ink"
                >
                  <Icon name="add" />
                  Add section
                </Button>
              </div>
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
