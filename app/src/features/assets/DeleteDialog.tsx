import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { deleteAssets } from "@/features/assets/organize";
import type { Use } from "@/features/assets/uses";
import { knownNow } from "@/features/editor/changes";
import { useOpenedVideo } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { trashName } from "@/lib/machine";
import { baseName } from "@/lib/paths";
import { nameOf } from "@/timeline/labels";

// More clips than this are said by how many there are.
const MOST_NAMED = 5;

/** The clips by their names, each once, with how many have it. */
function namesOf(uses: Use[]): string[] {
  const known = knownNow();
  const names = new Map<string, number>();
  for (const { sequence, clip } of uses) {
    const found = known?.document.sequences[sequence]?.clips[clip];
    if (known && found) {
      const name = nameOf(found, known);
      names.set(name, (names.get(name) ?? 0) + 1);
    }
  }
  return [...names].map(([name, count]) =>
    count > 1 ? `${name}, ${count} times` : name,
  );
}

/** Asks before files and folders go to the trash, and says which clips play them. */
export function DeleteDialog({
  paths,
  files,
  uses,
  onClose,
}: {
  /** What to delete, none of it inside another; the dialog is closed while null. */
  paths: string[] | null;
  /** The files among them and in the folders among them. */
  files: string[];
  /** The clips that play any of those. */
  uses: Use[];
  onClose: () => void;
}) {
  const asked = { paths: paths ?? [], files, uses };
  // What it asked last, which it keeps showing while it closes.
  const [last, setLast] = useState(asked);
  if (paths !== null && paths !== last.paths) {
    setLast(asked);
  }
  const { directory } = useOpenedVideo();
  const confirm = useRef<HTMLButtonElement>(null);
  const one = last.paths.length === 1;
  const isFolder = one && !last.files.includes(last.paths[0]);
  const names = namesOf(last.uses);
  return (
    <Dialog open={paths !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={
          one
            ? `Delete ${baseName(last.paths[0])}?`
            : `Delete ${countLabel(last.paths.length, "item")}?`
        }
        initialFocus={confirm}
        className="max-w-100"
      >
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-4">
          <p className="text-ink-muted">
            You can put {one ? "it" : "them"} back from the{" "}
            {trashName(directory)}
            {isFolder && last.files.length > 0
              ? `, with the ${countLabel(last.files.length, "file")} in it`
              : ""}
            .
          </p>
          {names.length > 0 && (
            <div className="flex gap-2 rounded-md border border-line bg-field px-2.5 py-2">
              <Icon name="warning" className="mt-0.5 text-ink-muted" />
              <div className="min-w-0 flex-1">
                <p>
                  {countLabel(last.uses.length, "clip")}{" "}
                  {last.uses.length === 1 ? "uses" : "use"}{" "}
                  {last.files.length === 1 ? "it" : "them"} and will show as not
                  found:
                </p>
                <ul className="mt-1 text-ink-muted">
                  {names.slice(0, MOST_NAMED).map((name) => (
                    <li key={name} className="truncate">
                      {name}
                    </li>
                  ))}
                  {names.length > MOST_NAMED && (
                    <li>and {names.length - MOST_NAMED} more</li>
                  )}
                </ul>
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="justify-end">
          <Button size="lg" onClick={onClose}>
            Keep {one ? "it" : "them"}
          </Button>
          <Button
            ref={confirm}
            size="lg"
            variant="danger"
            onClick={() => {
              void deleteAssets(last.paths);
              onClose();
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
