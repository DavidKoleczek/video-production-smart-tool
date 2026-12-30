import { useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import type { Asset } from "@/connection/api";
import { assetsNow, useAssets } from "@/features/assets/assets";
import { DRAG_TYPE, dragged } from "@/features/editor/dragging";
import { baseName } from "@/lib/paths";
import { cn } from "@/lib/utils";
import { ExistingVideoStrip } from "./ExistingVideoStrip";
import { formatClock } from "./plan";
import { BulletListEditor, NarrationEditor } from "./RichEditors";
import type {
  ExistingSectionVideo,
  PlanAsset,
  PlanSection,
  PlanTextCue,
  SectionTiming,
} from "./types";

function parseDurationInput(text: string): number | null {
  const clean = text.trim().replace(/\s*s$/i, "");
  if (!clean) {
    return null;
  }
  if (/^\d+(\.\d+)?$/.test(clean)) {
    const value = Number(clean);
    return value > 0 ? Number(value.toFixed(2)) : null;
  }
  const match = clean.match(/^(\d+):(\d{1,2})(\.\d+)?$/);
  if (match) {
    const total =
      Number(match[1]) * 60 + Number(match[2]) + Number(match[3] ?? 0);
    return total > 0 ? Number(total.toFixed(2)) : null;
  }
  return null;
}

function DurationControl({
  duration,
  timing,
  onChange,
}: {
  duration: number | null;
  timing: SectionTiming | undefined;
  onChange: (next: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");

  if (editing) {
    return (
      <input
        autoFocus
        aria-label="Estimated length"
        value={text}
        placeholder="0:05"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          onChange(parseDurationInput(text));
          setEditing(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setEditing(false);
          }
        }}
        className="h-6 w-16 rounded-sm border border-ink bg-panel px-2 text-center mono-annotation text-ink outline-none"
      />
    );
  }

  const shown = timing?.duration ?? duration;
  const inferred = timing?.source === "narration";
  return (
    <button
      type="button"
      title="Set estimated length"
      onClick={(event) => {
        event.stopPropagation();
        setText(duration !== null ? String(duration) : "");
        setEditing(true);
      }}
      className={cn(
        "inline-flex h-6 items-center rounded-sm border px-2 mono-annotation transition-colors focus-visible:focus-ring focus-visible:outline-none",
        shown !== null
          ? inferred
            ? "border-transparent text-ink-muted hover:border-line hover:text-ink"
            : "border-line bg-field text-ink hover:border-line-control"
          : "border-transparent text-ink-faint hover:border-line hover:text-ink-muted",
      )}
    >
      {shown !== null
        ? inferred
          ? `~${formatClock(shown)}`
          : formatClock(shown)
        : "—"}
    </button>
  );
}

function TransitionEdge({
  direction,
  value,
  autoFocus,
  onChange,
  onClear,
}: {
  direction: "in" | "out";
  value: string;
  autoFocus: boolean;
  onChange: (next: string) => void;
  onClear: () => void;
}) {
  return (
    <div
      className={cn(
        "group/tr flex items-center gap-2 px-5 py-2",
        direction === "in"
          ? "border-b border-line bg-field/60"
          : "border-t border-line bg-field/60",
      )}
    >
      <Icon name="transition" size={16} className="shrink-0 text-ink-faint" />
      <span className="shrink-0 mono-annotation text-ink-muted">
        {direction === "in" ? "In" : "Out"}
      </span>
      <input
        autoFocus={autoFocus}
        aria-label={direction === "in" ? "Transition in" : "Transition out"}
        value={value}
        placeholder={
          direction === "in"
            ? "How this section enters..."
            : "How this section leaves..."
        }
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          if (!value.trim()) {
            onClear();
          }
        }}
        className="min-w-0 flex-1 rounded-sm border border-transparent bg-transparent px-2.5 py-1 text-body text-ink outline-none placeholder:text-ink-faint hover:border-line focus:border-line-control focus:bg-panel"
      />
      <button
        type="button"
        aria-label={
          direction === "in" ? "Remove transition in" : "Remove transition out"
        }
        onClick={onClear}
        className="grid size-5 shrink-0 place-items-center rounded-sm text-ink-faint opacity-0 transition-opacity group-hover/tr:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 focus-visible:focus-ring focus-visible:outline-none"
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}

function AssetFilePickerList({
  assetPath,
  assets,
  onPick,
  onClose,
}: {
  assetPath: string | null;
  assets: Map<string, Asset>;
  onPick: (path: string | null) => void;
  onClose: () => void;
}) {
  const pickable = [...assets.values()].filter((each) => each.kind !== "other");

  return (
    <>
      <div className="mb-1 flex items-center justify-between px-1.5 py-0.5">
        <span className="text-label text-ink-muted">Project files</span>
        {assetPath && (
          <button
            type="button"
            onClick={() => {
              onPick(null);
              onClose();
            }}
            className="text-caption text-ink-muted hover:text-ink"
          >
            Unlink
          </button>
        )}
      </div>
      {pickable.length === 0 ? (
        <p className="px-2 py-3 text-center text-caption text-ink-muted">
          No project media files yet.
        </p>
      ) : (
        <ul className="max-h-60 overflow-y-auto">
          {pickable.map((item) => {
            const active = item.path === assetPath;
            return (
              <li key={item.path}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(item.path);
                    onClose();
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-body hover:bg-hover",
                    active && "bg-accent-soft text-ink",
                  )}
                >
                  <Icon
                    name={
                      item.kind === "audio"
                        ? "waveform"
                        : item.kind === "image"
                          ? "image"
                          : "film"
                    }
                    size={16}
                    className="shrink-0 text-ink-muted"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {baseName(item.path)}
                  </span>
                  {item.duration !== null && (
                    <span className="shrink-0 mono-annotation text-ink-muted">
                      {formatClock(item.duration)}
                    </span>
                  )}
                  {active && (
                    <Icon name="check" size={16} className="text-accent-ink" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function AssetFileControl({
  assetPath,
  assets,
  isViewing,
  onOpenAsset,
  onPick,
}: {
  assetPath: string | null;
  assets: Map<string, Asset>;
  isViewing: boolean;
  onOpenAsset: (path: string) => void;
  onPick: (path: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const resolved = assetPath ? assets.get(assetPath) : undefined;

  if (!assetPath) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              onClick={(event) => event.stopPropagation()}
              className="inline-flex h-6.5 max-w-full items-center gap-1.5 rounded-sm border border-dashed border-line px-2 text-left text-ink-muted transition-colors hover:border-line-control hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
            />
          }
        >
          <Icon name="attach" size={16} className="shrink-0 text-ink-muted" />
          <span className="truncate mono-value">Link file</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-1.5">
          <AssetFilePickerList
            assetPath={assetPath}
            assets={assets}
            onPick={onPick}
            onClose={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div
      className={cn(
        "inline-flex max-w-full items-stretch overflow-hidden rounded-sm border bg-panel transition-colors",
        isViewing
          ? "border-accent-ink bg-accent-soft/50"
          : "border-line hover:border-line-control",
      )}
    >
      <Tooltip content="Open in viewer">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpenAsset(assetPath);
          }}
          className="inline-flex h-6.5 min-w-0 items-center gap-1.5 px-2 text-left text-ink transition-colors hover:bg-hover focus-visible:focus-ring focus-visible:outline-none"
        >
          <Icon
            name={
              resolved?.kind === "audio"
                ? "waveform"
                : resolved?.kind === "image"
                  ? "image"
                  : resolved?.kind === "video"
                    ? "film"
                    : "attach"
            }
            size={16}
            className="shrink-0 text-ink-muted"
          />
          <span className="truncate mono-value">{baseName(assetPath)}</span>
          {resolved?.duration !== null && resolved?.duration !== undefined && (
            <span className="shrink-0 mono-annotation text-ink-muted">
              {formatClock(resolved.duration)}
            </span>
          )}
        </button>
      </Tooltip>
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip content="Change file">
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Change linked file"
                onClick={(event) => event.stopPropagation()}
                className="grid w-6 shrink-0 place-items-center border-l border-line text-ink-muted transition-colors hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
              />
            }
          >
            <Icon name="chevron" size={16} />
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent align="start" className="w-72 p-1.5">
          <AssetFilePickerList
            assetPath={assetPath}
            assets={assets}
            onPick={onPick}
            onClose={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export type SectionCardActions = {
  onPatch: (patch: Partial<PlanSection>, key?: string | null) => void;
  onAddTextCue: () => void;
  onUpdateTextCue: (cueId: string, patch: Partial<PlanTextCue>) => void;
  onRemoveTextCue: (cueId: string) => void;
  onAddAsset: (asset?: string | null, description?: string) => void;
  onUpdateAsset: (assetId: string, patch: Partial<PlanAsset>) => void;
  onRemoveAsset: (assetId: string) => void;
  onOpenAsset: (path: string) => void;
  onInsertBelow: () => void;
  onDuplicate: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onDiscuss: () => void;
  onPlayAt: (time: number) => void;
};

export function SectionCard({
  section,
  index,
  total,
  timing,
  existingVideo,
  viewingAssetPath,
  isSelected,
  isDragging,
  isDropTarget,
  canDelete,
  actions,
  onSelect,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  registerRef,
}: {
  section: PlanSection;
  index: number;
  total: number;
  timing: SectionTiming | undefined;
  existingVideo: ExistingSectionVideo | null;
  viewingAssetPath: string | null;
  isSelected: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  canDelete: boolean;
  actions: SectionCardActions;
  onSelect: () => void;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
  registerRef: (element: HTMLElement | null) => void;
}) {
  const { assets } = useAssets();
  const [showNarrationDraft, setShowNarrationDraft] = useState(false);
  const [showTransitionInDraft, setShowTransitionInDraft] = useState(false);
  const [showTransitionOutDraft, setShowTransitionOutDraft] = useState(false);
  const [fileDropOver, setFileDropOver] = useState(false);

  const hasNarration =
    section.narration.trim().length > 0 || showNarrationDraft;
  const hasTransitionIn =
    section.transitionIn.trim().length > 0 || showTransitionInDraft;
  const hasTransitionOut =
    section.transitionOut.trim().length > 0 || showTransitionOutDraft;
  const hasOnScreenText = section.onScreenText.length > 0;
  const hasAssets = section.assets.length > 0;

  const acceptsFileDrag = (event: DragEvent) =>
    event.dataTransfer.types.includes(DRAG_TYPE) ||
    dragged.get()?.kind === "assets";

  const handleCardDragOver = (event: DragEvent) => {
    if (acceptsFileDrag(event)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      if (!fileDropOver) {
        setFileDropOver(true);
      }
      return;
    }
    onDragOver(event);
  };

  const handleCardDrop = (event: DragEvent) => {
    if (acceptsFileDrag(event)) {
      event.preventDefault();
      setFileDropOver(false);
      const carried = dragged.get();
      const paths =
        carried?.kind === "assets"
          ? carried.paths
          : event.dataTransfer.getData(DRAG_TYPE).split("\n").filter(Boolean);
      const allAssets = assetsNow();
      for (const path of paths) {
        const found = allAssets.get(path);
        if (found && found.kind !== "other") {
          actions.onAddAsset(path, "");
        }
      }
      return;
    }
    onDrop(event);
  };

  return (
    <article
      ref={registerRef}
      onClick={onSelect}
      onDragOver={handleCardDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFileDropOver(false);
        }
      }}
      onDrop={handleCardDrop}
      className={cn(
        "group/section @container/card relative overflow-hidden rounded-lg border bg-panel transition-colors",
        fileDropOver
          ? "border-accent-ink ring-1 ring-accent-ink"
          : isSelected
            ? "border-line-control"
            : "border-line",
        isDragging && "opacity-45",
        isDropTarget &&
          "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-10 before:h-0.5 before:bg-accent-ink",
      )}
    >
      {hasTransitionIn && (
        <TransitionEdge
          direction="in"
          value={section.transitionIn}
          autoFocus={showTransitionInDraft && !section.transitionIn}
          onChange={(transitionIn) =>
            actions.onPatch({ transitionIn }, `plan:${section.id}:transitionIn`)
          }
          onClear={() => {
            setShowTransitionInDraft(false);
            if (section.transitionIn) {
              actions.onPatch({ transitionIn: "" });
            }
          }}
        />
      )}

      {/* Section header: short 1-4 word label, estimated length below, and one-line summary */}
      <div className="relative px-5 pt-4 pb-3">
        <span
          draggable
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          title="Drag to reorder section"
          className="absolute top-5 left-1 cursor-grab text-ink-faint opacity-0 transition-opacity group-hover/section:opacity-100 hover:text-ink-muted"
        >
          <Icon name="grip" size={16} />
        </span>

        <div className="flex items-center gap-2">
          <input
            aria-label="Section title"
            value={section.title}
            placeholder="Section title"
            onChange={(event) =>
              actions.onPatch(
                { title: event.target.value },
                `plan:${section.id}:title`,
              )
            }
            className="-ml-2.5 min-w-0 flex-1 rounded-sm border border-transparent bg-transparent px-2.5 py-1 text-[18px]/6.5 font-semibold tracking-[-0.015em] text-ink outline-none placeholder:text-ink-faint hover:border-line focus:border-line-control focus:bg-field"
          />

          <div className="flex shrink-0 items-center gap-0.5">
            <Tooltip content="Discuss in chat">
              <Button
                size="sm"
                icon
                aria-label="Discuss section in chat"
                onClick={(event) => {
                  event.stopPropagation();
                  actions.onDiscuss();
                }}
                className="opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100"
              >
                <Icon name="chat" />
              </Button>
            </Tooltip>

            <Tooltip
              content={
                section.collapsed ? "Expand section" : "Collapse section"
              }
            >
              <Button
                size="sm"
                icon
                aria-label={
                  section.collapsed ? "Expand section" : "Collapse section"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  actions.onPatch({ collapsed: !section.collapsed });
                }}
              >
                <Icon
                  name="chevron"
                  className={cn(
                    "transition-transform",
                    section.collapsed && "-rotate-90",
                  )}
                />
              </Button>
            </Tooltip>

            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="sm"
                    icon
                    aria-label="Section actions"
                    onClick={(event) => event.stopPropagation()}
                  />
                }
              >
                <Icon name="more" />
              </MenuTrigger>
              <MenuContent align="end" className="min-w-44">
                <MenuItem onClick={actions.onInsertBelow}>
                  <Icon name="add" className="text-ink-muted" />
                  Add section below
                </MenuItem>
                <MenuItem onClick={actions.onDuplicate}>
                  <Icon name="copy" className="text-ink-muted" />
                  Duplicate section
                </MenuItem>
                {index > 0 && (
                  <MenuItem onClick={actions.onMoveUp}>
                    <Icon
                      name="chevron"
                      className="rotate-180 text-ink-muted"
                    />
                    Move up
                  </MenuItem>
                )}
                {index < total - 1 && (
                  <MenuItem onClick={actions.onMoveDown}>
                    <Icon name="chevron" className="text-ink-muted" />
                    Move down
                  </MenuItem>
                )}
                {canDelete && (
                  <>
                    <MenuSeparator />
                    <MenuItem
                      onClick={actions.onDelete}
                      className="text-danger"
                    >
                      <Icon name="delete" />
                      Delete section
                    </MenuItem>
                  </>
                )}
              </MenuContent>
            </Menu>
          </div>
        </div>

        {/* Estimated length sits directly below the title row */}
        <div className="mt-1 flex items-center gap-2">
          <span className="text-caption text-ink-muted">Estimated length</span>
          <DurationControl
            duration={section.duration}
            timing={timing}
            onChange={(duration) => actions.onPatch({ duration })}
          />
        </div>

        {/* High-level description: a short, clear sentence or less */}
        <div className="mt-2 max-w-195">
          <textarea
            aria-label="Section summary"
            value={section.summary}
            rows={1}
            placeholder="Short summary of what this section is about..."
            onChange={(event) =>
              actions.onPatch(
                { summary: event.target.value },
                `plan:${section.id}:summary`,
              )
            }
            className="-mx-2.5 block field-sizing-content w-[calc(100%+1.25rem)] resize-none rounded-sm border border-transparent bg-transparent px-2.5 py-1.5 text-[14px]/5.5 text-ink-muted outline-none placeholder:text-ink-faint hover:border-line focus:border-line-control focus:bg-field focus:text-ink"
          />
        </div>
      </div>

      {/* Existing video preview: ONLY shown when clips exist on the timeline for this section */}
      {!section.collapsed && (
        <ExistingVideoStrip
          existing={existingVideo}
          onPlayAt={actions.onPlayAt}
        />
      )}

      {!section.collapsed && (
        <div className="flex flex-col gap-5 px-5 pt-1 pb-4">
          <div
            className={cn(
              "flex flex-col gap-5",
              (hasOnScreenText || hasAssets) &&
                "@4xl/card:grid @4xl/card:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.95fr)] @4xl/card:items-start @4xl/card:gap-7",
            )}
          >
            {/* Supporting production cues: stacked above in narrow cards, side-by-side right column on wide cards */}
            {(hasOnScreenText || hasAssets) && (
              <div className="flex min-w-0 flex-col gap-5 @4xl/card:order-2 @4xl/card:border-l @4xl/card:border-line/70 @4xl/card:pl-6">
                {/* On-screen text organized by timestamp (if any) */}
                {hasOnScreenText && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-label text-ink-muted">
                        On-screen text
                      </span>
                      <button
                        type="button"
                        onClick={actions.onAddTextCue}
                        className="rounded-sm px-1.5 py-0.5 text-caption text-ink-muted hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
                      >
                        + Add text
                      </button>
                    </div>
                    <div className="flex flex-col gap-2">
                      {section.onScreenText.map((cue) => (
                        <div
                          key={cue.id}
                          className="group/cue flex items-start gap-2"
                        >
                          <input
                            aria-label="On-screen text timestamp"
                            value={cue.at}
                            placeholder="0:00"
                            onChange={(event) =>
                              actions.onUpdateTextCue(cue.id, {
                                at: event.target.value,
                              })
                            }
                            className="mt-0.5 h-8 w-19 shrink-0 rounded-sm border border-line bg-field px-2 text-center mono-value text-ink outline-none placeholder:text-ink-faint focus:border-line-control"
                          />
                          <textarea
                            aria-label="On-screen text copy"
                            value={cue.text}
                            rows={1}
                            placeholder="Text shown on screen..."
                            onChange={(event) =>
                              actions.onUpdateTextCue(cue.id, {
                                text: event.target.value,
                              })
                            }
                            className="block field-sizing-content min-h-8 flex-1 resize-none rounded-sm border border-transparent bg-field/45 px-3 py-1.5 text-[14.5px]/5.75 text-ink outline-none placeholder:text-ink-faint hover:border-line focus:border-line-control focus:bg-field"
                          />
                          <button
                            type="button"
                            aria-label="Remove text cue"
                            onClick={() => actions.onRemoveTextCue(cue.id)}
                            className="mt-1.5 grid size-5 shrink-0 place-items-center rounded-sm text-ink-faint opacity-0 transition-opacity group-hover/cue:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 focus-visible:focus-ring focus-visible:outline-none"
                          >
                            <Icon name="close" size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Assets in this section (if any) */}
                {hasAssets && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-label text-ink-muted">Assets</span>
                      <button
                        type="button"
                        onClick={() => actions.onAddAsset(null, "")}
                        className="rounded-sm px-1.5 py-0.5 text-caption text-ink-muted hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
                      >
                        + Add asset
                      </button>
                    </div>
                    <div className="flex flex-col gap-2.5">
                      {section.assets.map((entry) => (
                        <div
                          key={entry.id}
                          className="group/asset flex flex-col gap-2 rounded-md border border-line/70 bg-field/40 px-4 py-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <AssetFileControl
                              assetPath={entry.asset}
                              assets={assets}
                              isViewing={
                                entry.asset !== null &&
                                viewingAssetPath === entry.asset
                              }
                              onOpenAsset={actions.onOpenAsset}
                              onPick={(asset) =>
                                actions.onUpdateAsset(entry.id, { asset })
                              }
                            />
                            <button
                              type="button"
                              aria-label="Remove asset"
                              onClick={() => actions.onRemoveAsset(entry.id)}
                              className="grid size-5 shrink-0 place-items-center rounded-sm text-ink-faint opacity-0 transition-opacity group-hover/asset:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 focus-visible:focus-ring focus-visible:outline-none"
                            >
                              <Icon name="close" size={16} />
                            </button>
                          </div>
                          <textarea
                            aria-label="Asset description"
                            value={entry.description}
                            rows={1}
                            placeholder="Describe what this asset is or which moment is used..."
                            onChange={(event) =>
                              actions.onUpdateAsset(entry.id, {
                                description: event.target.value,
                              })
                            }
                            className="-mx-2.5 block field-sizing-content w-[calc(100%+1.25rem)] resize-none rounded-sm border border-transparent bg-transparent px-2.5 py-1.5 text-[14px]/5.5 text-ink outline-none placeholder:text-ink-faint hover:border-line focus:border-line-control focus:bg-panel"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Primary editorial column: Narration + Section details at comfortable reading width */}
            <div
              className={cn(
                "flex min-w-0 flex-col gap-5",
                hasOnScreenText || hasAssets
                  ? "@4xl/card:order-1"
                  : "max-w-195",
              )}
            >
              {/* Narration / voice transcription (if any) */}
              {hasNarration && (
                <div className="group/narration flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-label text-ink-muted">
                      Narration / Voice
                    </span>
                    <div className="flex items-center gap-1.5">
                      {timing && timing.words > 0 && (
                        <span className="mono-annotation text-ink-muted">
                          {timing.words} words
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label="Remove narration"
                        onClick={() => {
                          setShowNarrationDraft(false);
                          actions.onPatch({ narration: "" });
                        }}
                        className="grid size-5 place-items-center rounded-sm text-ink-faint opacity-0 transition-opacity group-hover/narration:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100 focus-visible:focus-ring focus-visible:outline-none"
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </div>
                  </div>
                  <NarrationEditor
                    value={section.narration}
                    autoFocus={showNarrationDraft && !section.narration}
                    onChange={(narration) =>
                      actions.onPatch(
                        { narration },
                        `plan:${section.id}:narration`,
                      )
                    }
                    onBlurEmpty={() => setShowNarrationDraft(false)}
                  />
                </div>
              )}

              {/* Section details: ordered bullets of everything in this section */}
              <div className="flex flex-col gap-1.5">
                <span className="text-label text-ink-muted">
                  Section details
                </span>
                <div className="rounded-md border border-transparent px-3 py-2.5 transition-colors focus-within:border-line-control focus-within:bg-field/40 hover:border-line">
                  <BulletListEditor
                    value={section.bullets}
                    onChange={(bullets) =>
                      actions.onPatch({ bullets }, `plan:${section.id}:bullets`)
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Quiet add bar for optional parts that aren't present yet */}
          {(!hasOnScreenText ||
            !hasNarration ||
            !hasAssets ||
            !hasTransitionIn ||
            !hasTransitionOut) && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              {!hasOnScreenText && (
                <AddFieldButton
                  label="On-screen text"
                  onClick={actions.onAddTextCue}
                />
              )}
              {!hasNarration && (
                <AddFieldButton
                  label="Narration"
                  onClick={() => setShowNarrationDraft(true)}
                />
              )}
              {!hasAssets && (
                <AddFieldButton
                  label="Asset"
                  onClick={() => actions.onAddAsset(null, "")}
                />
              )}
              {!hasTransitionIn && (
                <AddFieldButton
                  label="Transition in"
                  onClick={() => setShowTransitionInDraft(true)}
                />
              )}
              {!hasTransitionOut && (
                <AddFieldButton
                  label="Transition out"
                  onClick={() => setShowTransitionOutDraft(true)}
                />
              )}
            </div>
          )}
        </div>
      )}

      {hasTransitionOut && (
        <TransitionEdge
          direction="out"
          value={section.transitionOut}
          autoFocus={showTransitionOutDraft && !section.transitionOut}
          onChange={(transitionOut) =>
            actions.onPatch(
              { transitionOut },
              `plan:${section.id}:transitionOut`,
            )
          }
          onClear={() => {
            setShowTransitionOutDraft(false);
            if (section.transitionOut) {
              actions.onPatch({ transitionOut: "" });
            }
          }}
        />
      )}
    </article>
  );
}

function AddFieldButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="inline-flex h-6 items-center gap-1 rounded-sm px-2 text-caption text-ink-muted transition-colors hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
    >
      <Icon name="add" size={16} className="size-3" />
      <span>{label}</span>
    </button>
  );
}
