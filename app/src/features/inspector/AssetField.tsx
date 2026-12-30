import { useState, type DragEvent } from "react";

import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Asset } from "@/connection/api";
import { thumbUrl, useAssets } from "@/features/assets/assets";
import { uploadAssets } from "@/features/assets/organize";
import { KIND_ICONS } from "@/features/assets/looks";
import { dragged } from "@/features/editor/dragging";
import { FilterList } from "@/features/inspector/FilterList";
import { video } from "@/features/video/video";
import { baseName, byName, folderOf } from "@/lib/paths";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/** One of the video's files: picked from a list, or dropped here from the files or from the computer. */
export function AssetField({
  label,
  value,
  placeholder = "None",
  accepts,
  clears = false,
  onChange,
}: {
  label: string;
  /** Its path; empty for none. */
  value: string;
  placeholder?: string;
  /** The kinds it can be; any when empty. */
  accepts: Asset["kind"][];
  /** Whether it can be none. */
  clears?: boolean;
  /** Null for none. */
  onChange: (path: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [isOver, setIsOver] = useState(false);
  const { assets } = useAssets();
  const media = useStore(video, (current) => current!.media);
  const takes = (asset: Asset | undefined): asset is Asset =>
    asset !== undefined &&
    (accepts.length === 0
      ? asset.kind !== "other"
      : accepts.includes(asset.kind));
  const choices = [...assets.values()]
    .filter(takes)
    .sort((a, b) => byName(a.path, b.path));
  const isMissing = value !== "" && !assets.has(value);

  const fromPanel = (): Asset | undefined => {
    const drag = dragged.get();
    return drag?.kind === "assets"
      ? drag.paths.map((path) => assets.get(path)).find(takes)
      : undefined;
  };
  const onDragOver = (event: DragEvent) => {
    if (fromPanel() || event.dataTransfer.types.includes("Files")) {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      setIsOver(true);
    }
  };
  const onDrop = (event: DragEvent) => {
    setIsOver(false);
    const asset = fromPanel();
    const files = [...event.dataTransfer.files];
    if (!asset && files.length === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (asset) {
      onChange(asset.path);
      return;
    }
    void uploadAssets(files.slice(0, 1)).then(([arrived]) => {
      if (takes(arrived)) {
        onChange(arrived.path);
      }
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`${label}: ${value ? baseName(value) : placeholder}`}
        title={value || undefined}
        onDragOver={onDragOver}
        onDragLeave={() => setIsOver(false)}
        onDrop={onDrop}
        className={cn(
          "flex h-7 min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm border bg-field px-2 outline-none focus-visible:focus-ring aria-expanded:border-ink aria-expanded:bg-panel",
          isOver
            ? "border-accent-ink bg-accent-soft"
            : "border-line-control hover:border-ink-muted",
        )}
      >
        <span className="shrink-0 text-label text-ink-muted">{label}</span>
        {isMissing && (
          <Icon
            name="warning"
            label="Missing"
            className="ml-auto text-danger"
          />
        )}
        <span
          className={cn(
            "min-w-0 truncate text-right text-label",
            isMissing ? "shrink" : "flex-1",
            value ? "text-ink" : "text-ink-faint",
          )}
        >
          {value ? baseName(value) : placeholder}
        </span>
        <Icon name="chevron" className="text-ink-muted" />
      </PopoverTrigger>
      <PopoverContent label={label} className="w-64">
        <FilterList
          label="Find a file"
          empty={
            choices.length === 0
              ? "None of the video's files fit here. Drop one on the field."
              : "No file has that name."
          }
          items={[
            ...(clears && value !== ""
              ? [{ value: "", label: "None", group: "" }]
              : []),
            ...choices.map((asset) => ({
              value: asset.path,
              label: baseName(asset.path),
              group: folderOf(asset.path),
              icon:
                asset.kind === "video" || asset.kind === "image" ? (
                  <img
                    src={thumbUrl(media, asset, { height: 48 })}
                    alt=""
                    loading="lazy"
                    className="h-5 w-8 shrink-0 bg-field object-cover"
                  />
                ) : (
                  <span className="grid h-5 w-8 shrink-0 place-items-center text-ink-muted">
                    <Icon name={KIND_ICONS[asset.kind]} />
                  </span>
                ),
            })),
          ]}
          current={value}
          onPick={(path) => {
            setOpen(false);
            onChange(path === "" ? null : path);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
