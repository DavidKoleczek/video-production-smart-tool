import { useRef, useState, type FormEvent, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Icon, type IconName } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { describe } from "@/connection/errors";
import { hasFiles, readDrop } from "@/features/assets/drops";
import { AgentFields } from "@/features/chat/AgentFields";
import { overlay } from "@/features/editor/ui";
import { titleFromPrompt } from "@/features/plan/plan";
import type { WorkspaceMode } from "@/features/plan/types";
import { useDialogSize } from "@/features/settings/settings";
import { droppedFiles, type NewFile } from "@/features/videos/incoming";
import { NewFiles } from "@/features/videos/NewFiles";
import { RateField } from "@/features/videos/RateField";
import { readRate } from "@/features/videos/rates";
import { SHAPES } from "@/features/videos/shapes";
import { createVideo } from "@/features/videos/videos";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// How large the drawing of each shape is, in pixels along its longer side.
const DRAWN = 32;

type StartOption = {
  id: WorkspaceMode;
  label: string;
  icon: IconName;
  mode: WorkspaceMode;
  withPlan: boolean;
};

const START_OPTIONS: StartOption[] = [
  {
    id: "plan",
    label: "Plan",
    icon: "details",
    mode: "plan",
    withPlan: true,
  },
  {
    id: "overview",
    label: "Overview",
    icon: "chat",
    mode: "overview",
    withPlan: false,
  },
  {
    id: "timeline",
    label: "Timeline",
    icon: "film",
    mode: "timeline",
    withPlan: false,
  },
];

/**
 * Starts a new video from a freeform description, optional files and length, the agent's model, starting view,
 * canvas shape, and frame rate, or skips straight into the full editor.
 */
export function NewVideoDialog() {
  const open = useStore(overlay) === "new-video";
  const resizing = useDialogSize("new-video");
  const description = useRef<HTMLTextAreaElement>(null);
  const close = () => overlay.set(null);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        title="New video"
        resizing={resizing}
        initialFocus={description}
        className="max-w-5xl"
      >
        {open && <NewVideoForm description={description} onDone={close} />}
      </DialogContent>
    </Dialog>
  );
}

function NewVideoForm({
  description,
  onDone,
}: {
  description: RefObject<HTMLTextAreaElement | null>;
  onDone: () => void;
}) {
  const [prompt, setPrompt] = useState("");
  // Freeform text; appended directly to the user's initial prompt when creating the video.
  const [length, setLength] = useState("");
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<NewFile[]>([]);
  const [isOver, setIsOver] = useState(false);
  const [selectedStart, setSelectedStart] = useState<WorkspaceMode>("plan");
  const [shape, setShape] = useState(0);
  const [rate, setRate] = useState("30");
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fps = readRate(rate);

  const chosen =
    START_OPTIONS.find((option) => option.id === selectedStart) ??
    START_OPTIONS[0];

  const make = async (override?: {
    prompt: string;
    length: string;
    withPlan: boolean;
    startMode: WorkspaceMode;
  }) => {
    if (fps === null) {
      return;
    }
    setMaking(true);
    setError(null);
    const { width, height } = SHAPES[shape];
    const chosenPrompt = override ? override.prompt : prompt;
    const chosenLength = override ? override.length : length;
    const resolvedTitle = title.trim() || titleFromPrompt(chosenPrompt);
    try {
      await createVideo({
        title: resolvedTitle,
        width,
        height,
        fps,
        prompt: chosenPrompt,
        length: chosenLength,
        withPlan: override ? override.withPlan : chosen.withPlan,
        startMode: override ? override.startMode : chosen.mode,
        files,
      });
      onDone();
    } catch (cause) {
      setError(describe(cause));
      setMaking(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void make();
  };

  const add = (more: NewFile[]) =>
    setFiles((current) => [
      ...current.filter(({ name }) => !more.some((each) => each.name === name)),
      ...more,
    ]);

  return (
    <form
      onSubmit={submit}
      onDragOver={(event) => {
        if (hasFiles(event.dataTransfer)) {
          event.preventDefault();
          setIsOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOver(false);
        }
      }}
      onDrop={(event) => {
        setIsOver(false);
        if (hasFiles(event.dataTransfer)) {
          event.preventDefault();
          void readDrop(event.dataTransfer).then((dropped) =>
            add(droppedFiles(dropped)),
          );
        }
      }}
      className="contents"
    >
      <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex shrink-0 grow flex-col @3xl:grid @3xl:min-h-124 @3xl:grid-cols-[minmax(0,1fr)_25rem]">
          <div className="flex min-w-0 flex-1 flex-col gap-5 p-5 @3xl:py-6">
            <div className="flex min-h-0 flex-1 flex-col">
              <Label htmlFor="video-description">
                Describe the video you want
              </Label>
              <Textarea
                id="video-description"
                ref={description}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                className="min-h-56 flex-1 resize-none px-3 py-2.5"
              />
            </div>

            <NewFiles
              files={files}
              isOver={isOver}
              onAdd={add}
              onRemove={(name) =>
                setFiles((current) =>
                  current.filter((each) => each.name !== name),
                )
              }
            />
          </div>

          <div className="flex flex-col gap-5 border-t border-line p-5 @3xl:border-t-0 @3xl:border-l @3xl:py-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_7.5rem]">
              <div>
                <Label htmlFor="video-title">Name</Label>
                <Input
                  id="video-title"
                  value={title}
                  placeholder={
                    prompt.trim() ? titleFromPrompt(prompt) : "Untitled"
                  }
                  autoComplete="off"
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
              <div>
                {/* Freeform length input; appended to the prompt rather than parsed as a fixed format. */}
                <Label htmlFor="video-length">Length</Label>
                <Input
                  id="video-length"
                  value={length}
                  autoComplete="off"
                  onChange={(event) => setLength(event.target.value)}
                />
              </div>
            </div>

            <AgentFields />

            <fieldset>
              <legend className="mb-1.5 text-label text-ink">
                Starting view
              </legend>
              <div className="grid grid-cols-3 gap-1.5">
                {START_OPTIONS.map((option) => {
                  const active = option.id === chosen.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedStart(option.id)}
                      className={cn(
                        "flex h-9 items-center gap-2 rounded-md border px-2.5 text-left transition-colors focus-visible:focus-ring focus-visible:outline-none",
                        active
                          ? "border-accent-ink bg-accent-soft text-ink"
                          : "border-line text-ink-muted hover:bg-hover hover:text-ink",
                      )}
                    >
                      <Icon
                        name={option.icon}
                        size={16}
                        className={active ? "text-accent-ink" : undefined}
                      />
                      <span className="min-w-0 truncate text-label">
                        {option.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-1.5 flex w-full items-baseline justify-between gap-2">
                <span className="text-label text-ink">Canvas</span>
                <span className="mono-annotation text-ink-muted">
                  {SHAPES[shape].width} × {SHAPES[shape].height}
                </span>
              </legend>
              <div className="grid grid-cols-5 gap-1.5">
                {SHAPES.map(({ name: label, ratio, width, height }, index) => (
                  <button
                    key={ratio}
                    type="button"
                    aria-pressed={index === shape}
                    onClick={() => setShape(index)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-md border px-1 py-2 text-ink-muted transition-colors focus-visible:focus-ring focus-visible:outline-none",
                      index === shape
                        ? "border-accent-ink bg-accent-soft text-ink"
                        : "border-line hover:bg-hover hover:text-ink",
                    )}
                  >
                    <span className="grid h-9 place-items-center">
                      <span
                        className="block border border-current"
                        style={{
                          width: (width / Math.max(width, height)) * DRAWN,
                          height: (height / Math.max(width, height)) * DRAWN,
                        }}
                      />
                    </span>
                    <span className="text-label">{label}</span>
                    <span className="mono-annotation">{ratio}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <RateField text={rate} onType={setRate} />
          </div>
        </div>
      </div>
      {error && (
        <div className="shrink-0 border-t border-line px-5 py-3">
          <Notice>{error}</Notice>
        </div>
      )}
      <DialogFooter className="gap-x-4">
        <Button
          size="lg"
          variant="secondary"
          disabled={making || fps === null}
          onClick={() =>
            void make({
              prompt: "",
              length: "",
              withPlan: false,
              startMode: "timeline",
            })
          }
        >
          Skip to editor
        </Button>
        <div className="ml-auto flex gap-2">
          <Button size="lg" onClick={onDone}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            type="submit"
            disabled={making || fps === null}
          >
            Create video
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}
