import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Segmented } from "@/components/ui/segmented";
import { useFiles } from "@/features/assets/assets";
import {
  browsing,
  closeFilter,
  lookFor,
  showKind,
} from "@/features/assets/browse";
import type { AssetKind, Top } from "@/features/assets/tree";
import { useStore } from "@/lib/store";

const KINDS: { value: AssetKind | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "video", label: "Video" },
  { value: "image", label: "Images" },
  { value: "audio", label: "Audio" },
];

/** What narrows the files down: a part of their names, and their kind when there are several. */
export function FileFilter({ top }: { top: Top }) {
  const { assets } = useFiles(top);
  const { query, kind } = useStore(browsing);
  const kinds = new Set([...assets.values()].map((asset) => asset.kind));
  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-b border-line p-1.5">
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          value={query}
          aria-label="Filter files"
          placeholder="Filter files..."
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => lookFor(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeFilter();
            }
          }}
          className="h-6 text-label"
        />
        {query && (
          <Button
            size="sm"
            icon
            aria-label="Clear"
            onClick={() => lookFor("")}
            className="text-ink-muted hover:text-ink"
          >
            <Icon name="close" />
          </Button>
        )}
      </div>
      {(kinds.size > 1 || kind !== null) && (
        <Segmented
          label="Kind"
          size="sm"
          full
          className="w-full *:px-1"
          value={kind === null ? "all" : (kind as string)}
          onChange={(value) =>
            showKind(value === "all" ? null : (value as AssetKind))
          }
          options={KINDS}
        />
      )}
    </div>
  );
}
