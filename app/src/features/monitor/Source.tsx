import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import { Tooltip } from "@/components/ui/tooltip";
import type { Asset } from "@/connection/api";
import { fileUrl, useFile } from "@/features/assets/assets";
import { KIND_ICONS } from "@/features/assets/looks";
import { EXPORTS, REFERENCES, TOP } from "@/features/assets/tree";
import { COMMANDS } from "@/features/editor/commands";
import { showVideoAgain } from "@/features/editor/editor";
import { expanded } from "@/features/editor/ui";
import { SourceBar } from "@/features/monitor/SourceBar";
import { Speed } from "@/features/monitor/Speed";
import {
  addPart,
  isToPlay,
  markPart,
  partOf,
  parts,
  setPart,
} from "@/features/monitor/sources";
import { Timecode } from "@/features/monitor/Timecode";
import { pause, speed, volume } from "@/features/stage/stage";
import { useDocument, video } from "@/features/video/video";
import { isPress, isTyping, keysLabel } from "@/lib/keys";
import { baseName, within } from "@/lib/paths";
import { createStore, useStore, type Store } from "@/lib/store";
import { cn } from "@/lib/utils";
import { CommandButton } from "@/shell/TopBar";
import { frameLength, timecode } from "@/timeline/time";

/** An export as a file to play. It is in no listing, so the player finds its length out. */
const exported = (path: string): Asset => ({
  path,
  kind: "video",
  size_bytes: 0,
  modified: "",
  duration: null,
  width: null,
  height: null,
  fps: null,
  has_audio: false,
});

/** Whether a file is one of the video's own, which are all that go on the timeline. */
const isOwn = (path: string) => within(path, TOP);

/** A file by itself, in place of the video, to look at and to take a part of. */
export function Source({
  path,
  backAction,
}: {
  path: string;
  backAction?: { label: string; icon?: IconName; onClick: () => void };
}) {
  const files = useStore(video, (open) => open!.files);
  const isExport = within(path, EXPORTS);
  const file = useFile(path);
  const asset = isExport ? exported(path) : file;
  const isReference = within(path, REFERENCES);

  // Two things playing at once would be heard over each other.
  useEffect(pause, [path]);

  return (
    <section
      aria-label={`File ${baseName(path)}`}
      className="absolute inset-0 z-10 flex flex-col bg-canvas"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 px-2">
        <Button size="sm" onClick={backAction?.onClick ?? showVideoAgain}>
          <Icon name={backAction?.icon ?? "back"} />
          {backAction?.label ?? "Back to the video"}
        </Button>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5 pr-1 text-ink-muted">
          <Icon name={KIND_ICONS[asset?.kind ?? "other"]} />
          <span className="truncate text-label text-ink">{baseName(path)}</span>
        </span>
      </header>
      {asset === undefined ? (
        <Center>
          <Notice title="The file is gone.">
            Put {baseName(path)} back in the video's folder, or pick another.
          </Notice>
        </Center>
      ) : asset.kind === "image" ? (
        <Picture asset={asset} url={fileUrl(files, path)} />
      ) : asset.kind === "other" ? (
        <Center>
          <Notice tone="neutral" icon="file">
            {isReference
              ? "This kind of file can't be shown here."
              : "This kind of file can't be shown here or put on the timeline."}
          </Notice>
        </Center>
      ) : (
        <Recording
          key={path}
          asset={asset}
          url={`${fileUrl(files, path)}?v=${encodeURIComponent(asset.modified)}`}
        />
      )}
    </section>
  );
}

function Center({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 place-items-center p-6">{children}</div>
  );
}

function AddButton({ asset, label }: { asset: Asset; label: string }) {
  if (!isOwn(asset.path)) {
    return null;
  }
  return (
    <Button
      variant="primary"
      aria-label={label}
      onClick={() => addPart(asset)}
      className="@max-xs:px-2"
    >
      <Icon name="insert" />
      <span className="@max-md:hidden">{label}</span>
      <span className="@max-xs:hidden @md:hidden">Add</span>
    </Button>
  );
}

type Shown = { asset: Asset; url: string };

/** A picture or a video fits the monitor, no larger than it is, and fills it once that is expanded. */
const fitting = (full: boolean) =>
  cn(
    "object-contain",
    full ? "size-full" : "max-h-full max-w-full ring-1 ring-ink/20",
  );

function Picture({ asset, url }: Shown) {
  const full = useStore(expanded);
  return (
    <>
      <div
        className={cn(
          "flex min-h-0 flex-1 items-center justify-center",
          !full && "p-6",
        )}
        style={full ? { background: "black" } : undefined}
      >
        <img
          src={`${url}?v=${encodeURIComponent(asset.modified)}`}
          alt=""
          className={fitting(full)}
        />
      </div>
      <footer className="flex h-11 shrink-0 items-center gap-2 px-3">
        <span className="min-w-0 flex-1 truncate mono-annotation text-ink-muted">
          {asset.width !== null && `${asset.width} × ${asset.height}`}
        </span>
        <CommandButton name="expand" icon="expand" pressed={full} />
        <AddButton asset={asset} label="Add to timeline" />
      </footer>
    </>
  );
}

/** What the player and the keys do to a file that plays. */
type Player = {
  clock: Store<number>;
  toggle: () => void;
  seek: (time: number) => void;
  step: (frames: number) => void;
};

function playerOf(media: () => HTMLMediaElement | null, fps: number): Player {
  const clock = createStore(0);
  const seek = (time: number) => {
    const element = media();
    if (element) {
      const last = Number.isFinite(element.duration) ? element.duration : 0;
      element.currentTime = Math.min(last, Math.max(0, time));
      clock.set(element.currentTime);
    }
  };
  return {
    clock,
    seek,
    toggle() {
      const element = media();
      if (element?.paused) {
        void element.play().catch(() => {});
      } else {
        element?.pause();
      }
    },
    step(frames) {
      media()?.pause();
      seek(clock.get() + frames * frameLength(fps));
    },
  };
}

function Recording({ asset, url }: Shown) {
  const full = useStore(expanded);
  const { fps } = useDocument();
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [player] = useState(() => playerOf(() => media.current, fps));
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [length, setLength] = useState(asset.duration ?? 0);
  const loud = useStore(volume);
  const rate = useStore(speed);
  const part = partOf(useStore(parts), asset.path);
  const { clock, seek, toggle, step } = player;
  const { path } = asset;
  // A part is marked to go on the timeline.
  const hasParts = isOwn(path);

  useEffect(() => {
    if (media.current) {
      media.current.volume = loud;
    }
  }, [loud]);

  useEffect(() => {
    if (media.current) {
      // What a file that is loaded again goes back to.
      media.current.defaultPlaybackRate = rate;
      media.current.playbackRate = rate;
    }
  }, [rate]);

  useEffect(() => {
    if (isToPlay(path)) {
      toggle();
    }
  }, [path, toggle]);

  // `timeupdate` comes a few times a second, which a moving line shows.
  useEffect(() => {
    if (!playing) {
      return;
    }
    let frame = requestAnimationFrame(function follow() {
      clock.set(media.current?.currentTime ?? 0);
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, clock]);

  // The keys that play and mark the video do it to the file while that is what shows.
  useEffect(() => {
    const actions: [readonly string[], () => void][] = [
      [COMMANDS.play.keys, toggle],
      [COMMANDS.stop.keys, () => media.current?.pause()],
      [COMMANDS.previousFrame.keys, () => step(-1)],
      [COMMANDS.nextFrame.keys, () => step(1)],
      [COMMANDS.toStart.keys, () => seek(0)],
      [COMMANDS.toEnd.keys, () => seek(Infinity)],
    ];
    if (hasParts) {
      actions.push(
        [
          COMMANDS.rangeStart.keys,
          () => markPart(path, "from", clock.get(), fps),
        ],
        [COMMANDS.rangeEnd.keys, () => markPart(path, "to", clock.get(), fps)],
        [
          COMMANDS.clearRange.keys,
          () => setPart(path, { from: null, to: null }),
        ],
      );
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const isIn = (what: string) =>
        event.target instanceof HTMLElement &&
        event.target.closest(what) !== null;
      const isArrow = event.key.startsWith("Arrow");
      const isEnd = event.key === "Home" || event.key === "End";
      if (
        isTyping(event.target) ||
        (isArrow && isIn("button, [role=slider], [role=tab], [role=tree]")) ||
        // They go through the files, from the one that shows.
        (isEnd && isIn("[role=tree]"))
      ) {
        return;
      }
      const action = actions.find(([keys]) =>
        keys.some((each) => isPress(event, each)),
      );
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        action[1]();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [clock, fps, hasParts, path, seek, step, toggle]);

  const events = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onError: () => setFailed(true),
    onLoadedMetadata: ({ currentTarget }: SyntheticEvent<HTMLMediaElement>) => {
      if (Number.isFinite(currentTarget.duration)) {
        setLength(currentTarget.duration);
      }
    },
  };
  const isVideo = asset.kind === "video";
  const bar = (
    <SourceBar
      asset={asset}
      length={length || 1}
      clock={clock}
      part={part}
      fps={fps}
      onSeek={seek}
      className={isVideo ? "h-10 shrink-0" : "h-32 w-full"}
    />
  );
  return (
    <>
      <div
        className={cn(
          "flex min-h-0 flex-1 items-center justify-center",
          isVideo ? !full && "p-4" : "px-3",
        )}
        style={full && isVideo ? { background: "black" } : undefined}
      >
        {failed ? (
          <Notice title="The file can't be played here.">
            Convert it to an H.264 MP4, or to a WAV or MP3 for sound, and add
            that instead.
          </Notice>
        ) : isVideo ? (
          <video
            ref={media}
            src={url}
            playsInline
            preload="auto"
            onClick={toggle}
            className={fitting(full)}
            {...events}
          />
        ) : (
          <>
            <audio ref={media} src={url} preload="auto" {...events} />
            {bar}
          </>
        )}
      </div>
      {isVideo && <div className="flex flex-col px-3 pb-1">{bar}</div>}
      <footer className="flex h-11 shrink-0 items-center gap-1 px-3 @max-md:px-2 @max-xs:gap-0.5">
        <Timecode
          clock={clock}
          fps={fps}
          onSeek={seek}
          className="@max-xs:w-16 @max-xs:shrink-0 @max-xs:px-1 @max-xs:mono-value"
        />
        <span className="truncate mono-annotation text-ink-muted @max-lg:hidden">
          {timecode(length, fps)}
        </span>
        <span className="min-w-0 flex-1" />
        {hasParts && (
          <EndButton
            command="rangeStart"
            label="Start the part here"
            icon="trim-start"
            pressed={part.from !== null}
            onClick={() => markPart(path, "from", clock.get(), fps)}
          />
        )}
        <Tooltip
          content={playing ? "Pause" : "Play"}
          keys={keysLabel(COMMANDS.play.keys[0])}
        >
          <Button
            variant="secondary"
            size="lg"
            icon
            aria-label={playing ? "Pause" : "Play"}
            onClick={toggle}
            className="mx-1"
          >
            <Icon name={playing ? "pause" : "play"} size={20} />
          </Button>
        </Tooltip>
        {hasParts && (
          <EndButton
            command="rangeEnd"
            label="End the part here"
            icon="trim-end"
            pressed={part.to !== null}
            onClick={() => markPart(path, "to", clock.get(), fps)}
          />
        )}
        <span className="min-w-0 flex-1" />
        <Speed />
        <CommandButton
          name="expand"
          icon="expand"
          pressed={full}
          className="mr-1 @max-2xs:hidden"
        />
        <AddButton
          asset={asset}
          label={
            part.from === null && part.to === null
              ? "Add to timeline"
              : `Add ${timecode((part.to ?? length) - (part.from ?? 0), fps)}`
          }
        />
      </footer>
    </>
  );
}

function EndButton({
  command,
  label,
  icon,
  pressed,
  onClick,
}: {
  command: "rangeStart" | "rangeEnd";
  label: string;
  icon: IconName;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label} keys={keysLabel(COMMANDS[command].keys[0])}>
      <Button
        size="sm"
        icon
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
      >
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}
