import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Meter } from "@/components/ui/meter";
import { Notice } from "@/components/ui/notice";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  callTool,
  type RecordingDevice,
  type RecordingSources,
} from "@/connection/api";
import { describe } from "@/connection/errors";
import { overlay } from "@/features/editor/ui";
import {
  deviceOf,
  has,
  inPlace,
  picksOf,
  sourcesOf,
  toggled,
  type Source,
} from "@/features/recording/picks";
import { QualityPick } from "@/features/recording/QualityPick";
import {
  hearMicrophone,
  openWindow,
  recording,
  seeCamera,
  startRecording,
  type Devices,
} from "@/features/recording/recording";
import {
  updateSettings,
  useDialogSize,
  useSettings,
} from "@/features/settings/settings";
import { hasControl } from "@/lib/keys";
import { nameProblem } from "@/lib/paths";
import { poll } from "@/lib/poll";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// About as often as the camera has a new picture to look at.
const SEEN_MS = 50;
// Often enough for the meter to follow a voice.
const HEARD_MS = 80;

/** Something to record, with what it shows now. A click picks it alone, and its box picks it along with others. */
function Tile({
  source,
  name,
  isMinimized = false,
  picked,
  pickedRef,
  onPick,
  onToggle,
  onStart,
}: {
  source: Source;
  name: string;
  /** Whether it is a window that shows nothing until it is opened. */
  isMinimized?: boolean;
  picked: boolean;
  /** Where the tile goes while it is picked. */
  pickedRef: Ref<HTMLDivElement>;
  onPick: () => void;
  onToggle: () => void;
  onStart: () => void;
}) {
  const [picture, setPicture] = useState<string | null>(null);
  const key = JSON.stringify(source);
  useEffect(() => {
    if (isMinimized) {
      return;
    }
    let gone = false;
    const read = () =>
      void callTool("read_recording_picture", JSON.parse(key) as Source).then(
        (read) => !gone && setPicture(read.picture),
        // It can be recorded without one.
        () => {},
      );
    read();
    window.addEventListener("focus", read);
    return () => {
      gone = true;
      window.removeEventListener("focus", read);
    };
  }, [key, isMinimized]);
  const clicked = (event: MouseEvent) =>
    hasControl(event) ? onToggle() : onPick();
  return (
    <div ref={picked ? pickedRef : undefined} className="relative min-w-0">
      <button
        type="button"
        aria-pressed={picked}
        title={name}
        onClick={clicked}
        onDoubleClick={(event) => !hasControl(event) && onStart()}
        className={cn(
          "flex w-full flex-col gap-1.5 rounded-md border p-1.5 text-left focus-visible:focus-ring focus-visible:outline-none",
          picked
            ? "border-accent-ink bg-accent-soft"
            : "border-line hover:bg-hover",
        )}
      >
        <span className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-sm bg-canvas text-caption text-ink-faint">
          {isMinimized ? (
            "Minimized"
          ) : picture ? (
            <img
              src={picture}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full object-contain"
            />
          ) : (
            <Icon name="monitor" size={24} />
          )}
        </span>
        <span className="block w-full truncate text-label">{name}</span>
      </button>
      <Checkbox
        checked={picked}
        onChange={onToggle}
        label={`Also record ${name}`}
        className="absolute top-3 right-3"
      />
    </div>
  );
}

function Tiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label}>
      <h3 className="mb-1.5 text-label text-ink-muted">{label}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
        {children}
      </div>
    </section>
  );
}

/** Picks which microphone or camera to record with, if any. */
function DevicePick({
  kind,
  devices,
  picked,
  onPick,
  children,
}: {
  kind: "microphone" | "camera";
  devices: RecordingDevice[];
  /** Its id; null for none. */
  picked: string | null;
  onPick: (id: string | null) => void;
  children?: ReactNode;
}) {
  const isDisabled = devices.length === 0;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Icon
        name={kind}
        className={
          isDisabled ? "text-ink-faint" : picked ? "text-ink" : "text-ink-muted"
        }
      />
      <div className="min-w-0 flex-1">
        <Select
          label={kind === "camera" ? "Camera" : "Microphone"}
          value={picked ?? ""}
          disabled={isDisabled}
          onChange={(id) => onPick(id || null)}
          items={[
            { value: "", label: `No ${kind}` },
            ...devices.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          className="data-disabled:border-line"
        />
      </div>
      {children}
    </div>
  );
}

/**
 * What `read` gives for the camera or microphone `device` now, null until it gives something, and whether it failed. It is
 * on for as long as this is used, so it is ready once the recording starts.
 */
function useDevice<Read>(
  read: (device: string | null) => Promise<Read | null>,
  device: string,
  every: number,
  onError: (error: string | null) => void,
) {
  const { busy } = useStore(recording);
  const [last, setLast] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // It goes to the recording as that starts.
    if (busy) {
      return;
    }
    let stop: (() => void) | undefined;
    const begin = () => {
      stop?.();
      setFailed(false);
      onError(null);
      stop = poll(async () => {
        try {
          const now = await read(device);
          setLast((before) => now ?? before);
        } catch (cause) {
          stop?.();
          setFailed(true);
          onError(describe(cause));
        }
      }, every);
    };
    begin();
    // The person may have closed what else was using it.
    window.addEventListener("focus", begin);
    return () => {
      stop?.();
      window.removeEventListener("focus", begin);
    };
  }, [read, device, every, busy, onError]);
  useEffect(
    () => () => {
      onError(null);
      void read(null).catch(() => {});
    },
    [read, onError],
  );
  return { last, failed };
}

type DeviceProps = {
  /** Its id. */
  device: string;
  onError: (error: string | null) => void;
};

function CameraPreview({ device, onError }: DeviceProps) {
  const { last, failed } = useDevice(seeCamera, device, SEEN_MS, onError);
  if (failed) {
    return <Icon name="warning" size={24} />;
  }
  if (last) {
    return (
      <img
        src={last}
        alt="What the camera shows"
        draggable={false}
        className="size-full object-contain"
      />
    );
  }
  return <LoadingMark />;
}

function CameraView({
  device,
  onError,
}: {
  /** Its id; null while no camera is picked. */
  device: string | null;
  onError: (error: string | null) => void;
}) {
  return (
    <div
      className={cn(
        "grid aspect-video w-44 shrink-0 place-items-center overflow-hidden rounded-sm border border-line text-ink-faint",
        device ? "bg-canvas" : "bg-field",
      )}
    >
      {device ? (
        <CameraPreview device={device} onError={onError} />
      ) : (
        <Icon name="camera" size={24} />
      )}
    </div>
  );
}

function MicrophoneMeter({ device, onError }: DeviceProps) {
  const { last, failed } = useDevice(hearMicrophone, device, HEARD_MS, onError);
  return <Meter label="Microphone" level={failed ? 0 : (last ?? 0)} />;
}

/** What the button that starts says, which names what is recorded when that is nothing of the screen. */
function startLabel(count: number, { microphone, camera }: Devices): string {
  if (count > 0 || !(microphone || camera)) {
    return count > 1 ? `Start recording (${count})` : "Start recording";
  }
  const what = [...(camera ? ["camera"] : []), ...(microphone ? ["mic"] : [])];
  return `Record ${what.join(" and ")} only`;
}

/** What there is to record, read again as the person comes back from opening a window. */
function useSources() {
  const [sources, setSources] = useState<RecordingSources | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(
    () =>
      callTool("list_recording_sources", {}).then(
        (listed) => {
          setSources((before) => inPlace(before, listed));
          setError(null);
        },
        (cause: unknown) => setError(describe(cause)),
      ),
    [],
  );
  useEffect(() => {
    const again = () => void read();
    again();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [read]);
  return { sources, error, read };
}

/** Has the first element it is given come into view, since what was picked before can be far down the list. */
function useFirstInView() {
  const came = useRef(false);
  return useCallback((element: HTMLElement | null) => {
    if (element && !came.current) {
      came.current = true;
      element.scrollIntoView({ block: "nearest" });
    }
  }, []);
}

function RecordForm({ onDone }: { onDone: () => void }) {
  const { sources, error: unread, read } = useSources();
  const { busy, error } = useStore(recording);
  const {
    record_picks,
    record_sound,
    record_pointer,
    record_microphone,
    record_camera,
  } = useSettings().settings;
  const [typed, setTyped] = useState("");
  const [unseen, setUnseen] = useState<string | null>(null);
  const [unheard, setUnheard] = useState<string | null>(null);
  const name = typed.trim();
  const problem = name === "" ? null : nameProblem(name);
  // One closed since it was picked is not there to record.
  const picked = sources ? sourcesOf(record_picks, sources) : [];
  const pickedRef = useFirstInView();
  const devices: Devices = {
    microphone: deviceOf(record_microphone, sources?.microphones ?? []),
    camera: deviceOf(record_camera, sources?.cameras ?? []),
  };
  // One that kept a recording from starting may be the one that shows as well.
  const problems = new Set(
    [unread, error, unseen, unheard].filter((each) => each !== null),
  );
  const isPicked =
    picked.length > 0 || devices.microphone !== null || devices.camera !== null;

  const start = async (wanted: Source[]) => {
    if (problem === null && (await startRecording(wanted, devices, name))) {
      onDone();
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isPicked) {
      void start(picked);
    }
  };
  // Kept, since the hotkey records what was picked last.
  const pick = (next: Source[], from: RecordingSources) => {
    updateSettings((current) => ({
      ...current,
      record_picks: picksOf(next, from),
    }));
    for (const { id, is_minimized } of from.windows) {
      if (is_minimized && has(next, { window: id })) {
        void openWindow(id).then(read);
      }
    }
  };
  const tile = (source: Source, from: RecordingSources) => ({
    source,
    picked: has(picked, source),
    pickedRef,
    onPick: () => pick([source], from),
    onToggle: () => pick(toggled(picked, source), from),
    onStart: () => void start([source]),
  });

  return (
    <form onSubmit={submit} className="contents">
      <div className="flex min-h-0 flex-auto flex-col gap-4 overflow-y-auto px-5 py-4">
        {[...problems].map((each) => (
          <Notice key={each}>{each}</Notice>
        ))}
        {sources && (
          <>
            <Tiles label="Monitors">
              {sources.monitors.map(({ number }) => (
                <Tile
                  key={number}
                  {...tile({ monitor: number }, sources)}
                  name={`Monitor ${number}`}
                />
              ))}
            </Tiles>
            {sources.windows.length > 0 && (
              <Tiles label="Windows">
                {sources.windows.map(({ id, title, is_minimized }) => (
                  <Tile
                    key={id}
                    {...tile({ window: id }, sources)}
                    name={title}
                    isMinimized={is_minimized}
                  />
                ))}
              </Tiles>
            )}
          </>
        )}
      </div>
      <div className="@container shrink-0 border-t border-line px-5 py-3">
        <div className="flex flex-col gap-3 @xl:flex-row @xl:items-center @xl:gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <DevicePick
              kind="microphone"
              devices={sources?.microphones ?? []}
              picked={devices.microphone}
              onPick={(record_microphone) =>
                updateSettings((current) => ({
                  ...current,
                  record_microphone,
                }))
              }
            >
              {devices.microphone ? (
                <MicrophoneMeter
                  device={devices.microphone}
                  onError={setUnheard}
                />
              ) : (
                <Meter label="Microphone" level={0} disabled />
              )}
            </DevicePick>
            <DevicePick
              kind="camera"
              devices={sources?.cameras ?? []}
              picked={devices.camera}
              onPick={(record_camera) =>
                updateSettings((current) => ({ ...current, record_camera }))
              }
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex h-7 shrink-0 items-center gap-2">
                <Icon
                  name="computer-audio"
                  className={record_sound ? "text-ink" : "text-ink-muted"}
                />
                <Switch
                  checked={record_sound}
                  onChange={(next) =>
                    updateSettings((current) => ({
                      ...current,
                      record_sound: next,
                    }))
                  }
                >
                  Computer sound
                </Switch>
              </div>
              <div className="flex h-7 shrink-0 items-center gap-2">
                <Icon
                  name="select"
                  className={record_pointer ? "text-ink" : "text-ink-muted"}
                />
                <Switch
                  checked={record_pointer}
                  onChange={(next) =>
                    updateSettings((current) => ({
                      ...current,
                      record_pointer: next,
                    }))
                  }
                >
                  Mouse pointer
                </Switch>
              </div>
              <div className="min-w-52 flex-1">
                <QualityPick />
              </div>
            </div>
          </div>
          <CameraView device={devices.camera} onError={setUnseen} />
        </div>
      </div>
      <DialogFooter className="gap-x-4">
        <div className="relative flex items-center gap-2">
          <Label htmlFor="recording-name" className="mb-0">
            Name
          </Label>
          <Input
            id="recording-name"
            value={typed}
            placeholder="recording"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={problem !== null}
            onChange={(event) => setTyped(event.target.value)}
            className="w-44"
          />
          {problem && (
            <p
              role="alert"
              className="absolute bottom-full left-0 mb-1 rounded-md bg-raised px-2 py-1 text-caption whitespace-nowrap text-danger shadow-popover"
            >
              {problem}
            </p>
          )}
        </div>
        <div className="ml-auto flex gap-2">
          <Button size="lg" onClick={onDone}>
            Cancel
          </Button>
          <Button
            size="lg"
            variant="primary"
            type="submit"
            disabled={!isPicked || problem !== null || busy !== null}
          >
            {busy === "starting" ? <LoadingMark /> : <Icon name="record" />}
            {busy === "starting"
              ? "Starting"
              : startLabel(picked.length, devices)}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

/** Asks what to record into the open video. */
export function RecordDialog() {
  const open = useStore(overlay) === "record";
  const resizing = useDialogSize("record");
  const close = () => overlay.set(null);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent title="Record" resizing={resizing} className="max-w-180">
        <RecordForm onDone={close} />
      </DialogContent>
    </Dialog>
  );
}
