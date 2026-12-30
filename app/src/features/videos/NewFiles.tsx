import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { callTool } from "@/connection/api";
import { describe } from "@/connection/errors";
import { RemoveButton } from "@/features/feedback/ReferenceChips";
import type { NewFile } from "@/features/videos/incoming";
import { machineName } from "@/lib/paths";
import { cn } from "@/lib/utils";

/** The files a new video is made from, which are chosen here or dropped on the dialog. */
export function NewFiles({
  files,
  isOver,
  onAdd,
  onRemove,
}: {
  files: NewFile[];
  /** Whether files are being dragged over the dialog. */
  isOver: boolean;
  onAdd: (files: NewFile[]) => void;
  onRemove: (name: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const choose = async () => {
    setError(null);
    try {
      const { paths } = await callTool("choose_assets", {});
      onAdd(paths.map((path) => ({ name: machineName(path), path })));
    } catch (cause) {
      setError(describe(cause));
    }
  };
  return (
    <div className="shrink-0">
      <span className="mb-1.5 block text-label text-ink">Files</span>
      <div
        className={cn(
          "flex max-h-31 flex-wrap items-center gap-1.5 overflow-y-auto rounded-md border border-dashed border-line-control p-2",
          isOver && "border-accent-ink bg-accent-soft",
        )}
      >
        {files.map(({ name }) => (
          <span
            key={name}
            title={name}
            className="inline-flex h-6 max-w-48 min-w-0 items-stretch overflow-hidden rounded-sm border border-line-control bg-panel text-ink"
          >
            <span className="truncate px-1.5 text-label leading-5.5">
              {name}
            </span>
            <RemoveButton name={name} onClick={() => onRemove(name)} />
          </span>
        ))}
        <Button size="sm" onClick={() => void choose()}>
          <Icon name="add" />
          Add files
        </Button>
      </div>
      {error && <Notice>{error}</Notice>}
    </div>
  );
}
