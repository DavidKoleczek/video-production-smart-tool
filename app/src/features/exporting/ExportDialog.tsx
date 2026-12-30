import { useRef, useState, type FormEvent, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { FormRow } from "@/components/ui/form-row";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import type { AppSettings, Canvas } from "@/connection/api";
import { overlay } from "@/features/editor/ui";
import {
  exporting,
  markedPart,
  showExports,
  startExport,
} from "@/features/exporting/exporting";
import { ownSize, sizesOf } from "@/features/exporting/sizes";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { video } from "@/features/video/video";
import { nameProblem } from "@/lib/paths";
import { useStore } from "@/lib/store";

const EXTENSION = ".mp4";

function ExportForm({
  canvas,
  nameField,
  onDone,
}: {
  canvas: Canvas;
  nameField: RefObject<HTMLInputElement | null>;
  onDone: () => void;
}) {
  const { listing, busy, error } = useStore(exporting);
  const { export_size, export_quality } = useSettings().settings;
  const [typed, setTyped] = useState(listing.name);
  const [replace, setReplace] = useState(true);
  const [marked] = useState(markedPart);
  const [isWhole, setIsWhole] = useState(true);
  const name = typed.trim() || listing.name;
  const problem = nameProblem(name);
  const file = `${name}${EXTENSION}`;
  const isTaken = listing.files.some(
    (each) => each.toLowerCase() === file.toLowerCase(),
  );
  const own = ownSize(canvas);
  const change = (next: Partial<AppSettings>) =>
    updateSettings((current) => ({ ...current, ...next }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (problem !== null) {
      return;
    }
    const isStarted = await startExport({
      name,
      replace,
      size: export_size,
      quality: export_quality,
      part: isWhole ? null : marked,
    });
    if (isStarted) {
      onDone();
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <div className="flex min-h-0 flex-auto flex-col gap-2 overflow-y-auto px-5 py-4">
        {error && <Notice className="mb-1 whitespace-pre-line">{error}</Notice>}
        <FormRow label="Name">
          <div className="min-w-0 flex-1">
            <Input
              ref={nameField}
              value={typed}
              aria-label="Name"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={problem !== null}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setTyped(event.target.value)}
            />
            {problem && (
              <p role="alert" className="mt-1 text-caption text-danger">
                {problem}
              </p>
            )}
          </div>
          {listing.files.length > 0 && (
            <Tooltip content="Open the exports folder">
              <Button
                icon
                aria-label="Open the exports folder"
                onClick={() => void showExports()}
              >
                <Icon name="folder" />
              </Button>
            </Tooltip>
          )}
        </FormRow>
        <FormRow label="Size">
          <Segmented
            label="Size"
            value={`${export_size ?? own}`}
            onChange={(size) =>
              // Its own size stays that of each video.
              change({
                export_size: Number(size) === own ? null : Number(size),
              })
            }
            options={sizesOf(canvas).map(({ pixels, label }) => ({
              value: `${pixels}`,
              label,
            }))}
          />
        </FormRow>
        <FormRow label="Quality">
          <Segmented
            label="Quality"
            value={export_quality}
            onChange={(export_quality) => change({ export_quality })}
            options={[
              { value: "highest", label: "Highest" },
              { value: "high", label: "High" },
              { value: "smaller", label: "Smaller file" },
            ]}
          />
        </FormRow>
        {marked && (
          <FormRow label="Length">
            <Segmented
              label="Length"
              value={isWhole ? "whole" : "marked"}
              onChange={(length) => setIsWhole(length === "whole")}
              options={[
                { value: "whole", label: "Whole video" },
                { value: "marked", label: "Marked range" },
              ]}
            />
          </FormRow>
        )}
      </div>
      <DialogFooter className="gap-x-4">
        {isTaken && (
          <Switch checked={replace} onChange={setReplace} title={file}>
            Replace the last one
          </Switch>
        )}
        <div className="ml-auto flex gap-2">
          <Button size="lg" onClick={onDone}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            type="submit"
            disabled={problem !== null || busy !== null}
          >
            {busy === "starting" ? <LoadingMark /> : <Icon name="export" />}
            Export
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

/** Asks how to export the open video. */
export function ExportDialog() {
  const open = useStore(overlay) === "export";
  const canvas = useStore(video, (current) => current?.document.canvas ?? null);
  const nameField = useRef<HTMLInputElement>(null);
  const close = () => overlay.set(null);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        title="Export"
        initialFocus={nameField}
        className="max-w-120"
      >
        {canvas && (
          <ExportForm canvas={canvas} nameField={nameField} onDone={close} />
        )}
      </DialogContent>
    </Dialog>
  );
}
