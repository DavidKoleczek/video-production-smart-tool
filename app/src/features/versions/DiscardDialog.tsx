import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import type { Version } from "@/connection/api";
import { discardWorkingChanges } from "@/features/versions/acting";
import { useVersions } from "@/features/versions/versions";
import { givenLabel, shortVersion } from "@/features/versions/words";

/** Confirms discarding uncommitted edits and returning cleanly to `head`. */
export function DiscardDialog({
  head,
  open,
  onOpenChange,
}: {
  head: Version | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { busy } = useVersions();
  if (!head) {
    return null;
  }
  const tag = shortVersion(head);
  const label = givenLabel(head);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Discard unsaved changes?" className="max-w-100">
        <p className="px-5 py-4 text-body text-ink-muted">
          Your uncommitted edits to the timeline and local components since{" "}
          <span className="mono-value text-ink">{tag}</span>
          {label ? ` (${label})` : ""} will be removed.
        </p>
        <DialogFooter className="justify-end">
          <Button size="lg" onClick={() => onOpenChange(false)}>
            Keep editing
          </Button>
          <Button
            size="lg"
            variant="danger"
            disabled={busy}
            onClick={() => {
              void discardWorkingChanges().then((done) => {
                if (done) {
                  onOpenChange(false);
                }
              });
            }}
          >
            Discard changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
