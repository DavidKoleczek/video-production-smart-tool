import type { Asset, Clip, Sequence } from "@/connection/api";
import { Icon, type IconName } from "@/components/ui/icon";
import { ClipCanvas } from "@/features/timeline/ClipCanvas";
import { keyTimes } from "@/features/timeline/keys";
import { FILLS, KIND_ICONS } from "@/features/timeline/looks";
import { detailOf, soundArea, STRIP } from "@/features/timeline/zones";
import { cn } from "@/lib/utils";
import type { Cue } from "@/stage/protocol";
import { speedOf, tracksOf, type Kind } from "@/timeline/edits";
import type { ClipKind, LabelColor } from "@/timeline/labels";
import { endOf, lengthLabel, lengthOf } from "@/timeline/time";

/** Everything a clip shows of itself, worked out from the video around it. */
export type Facts = {
  name: string;
  kind: ClipKind;
  color: LabelColor;
  asset: Asset | null;
  trackKind: Kind;
  /** The sequence it plays, when it plays one. */
  nested: Sequence | null;
  /** What makes it, for a clip whose name is its own words. */
  subtitle: string | null;
  /** Whether it does not show or cannot be heard, by itself or for its track. */
  isOff: boolean;
  isLocked: boolean;
  isHeard: boolean;
  /** What is wrong with it, in words. */
  problem: string | null;
};

/** What a clip looks like, `width` by `height` pixels large. */
export function ClipFace({
  clip,
  facts,
  scale,
  width,
  height,
  drawn,
  covered = NOTHING_COVERED,
  cues = NO_CUES,
  isPicked = false,
}: {
  clip: Clip;
  facts: Facts;
  scale: number;
  width: number;
  height: number;
  /** The part that is drawn, in pixels from the clip's start. */
  drawn: { from: number; to: number };
  /** How much of either end a transition is over, which its name stays clear of. */
  covered?: { start: number; end: number };
  cues?: Cue[];
  isPicked?: boolean;
}) {
  const { kind, color, asset, trackKind, isOff } = facts;
  const detail = detailOf(width - covered.start - covered.end);
  const sound =
    facts.isHeard && kind !== "sequence" ? soundArea(height, trackKind) : null;
  const isDrawn =
    detail.face &&
    height > STRIP + 4 &&
    (kind === "video" || kind === "image" || kind === "audio");

  return (
    <div
      className={cn(
        "absolute inset-0 overflow-clip",
        isOff ? "bg-field text-ink-muted" : ["text-on-pastel", FILLS[color]],
      )}
    >
      {isDrawn && drawn.to > drawn.from && (
        <ClipCanvas
          clip={clip}
          asset={asset}
          scale={scale}
          from={drawn.from}
          to={drawn.to}
          height={height - STRIP}
          sound={sound}
          isMirrored={trackKind === "audio"}
          hasLine={isPicked && sound !== null}
          isOff={isOff}
        />
      )}
      {facts.nested && height > STRIP + 8 && (
        <Miniature
          sequence={facts.nested}
          from={clip.content.source_in}
          duration={clip.duration}
        />
      )}
      {detail.face && (
        <Moments clip={clip} cues={cues} scale={scale} width={width} />
      )}
      {detail.icon && (
        <Title
          clip={clip}
          facts={facts}
          covered={covered}
          width={width}
          detail={detail}
          // Low clips have one line under the name, which what happens over the clip goes on first.
          hasSubtitle={
            height >= 48 ||
            (height >= 32 && cues.length === 0 && keyTimes(clip).length === 0)
          }
        />
      )}
      {isOff && (
        <span
          aria-hidden
          className={cn("absolute inset-y-0 left-0 w-0.75", FILLS[color])}
        />
      )}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 border border-line-control",
          !isOff && "dark:hidden",
        )}
      />
    </div>
  );
}

const NOTHING_COVERED = { start: 0, end: 0 };
const NO_CUES: Cue[] = [];

/** The strip with a clip's name, which stays in view while any of the clip is. */
function Title({
  clip,
  facts,
  covered,
  width,
  detail,
  hasSubtitle,
}: {
  clip: Clip;
  facts: Facts;
  covered: { start: number; end: number };
  width: number;
  detail: ReturnType<typeof detailOf>;
  hasSubtitle: boolean;
}) {
  const { name, kind, isOff, problem, subtitle } = facts;
  // Kept within the clip, so a name gone by at the left does not come out at the right.
  const most = Math.max(covered.start + 4, width - 90);
  const inset = `clamp(${covered.start + 4}px, calc((var(--from) - var(--left)) * 1px + 6px), ${most}px)`;
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0"
      style={{ paddingLeft: inset, paddingRight: covered.end + 4 }}
    >
      <div className="flex h-4 min-w-0 items-center gap-1">
        <Icon
          name={problem || kind === "missing" ? "warning" : KIND_ICONS[kind]}
          className="size-3"
        />
        {detail.name && (
          <span className="min-w-0 truncate text-caption font-medium">
            {name}
          </span>
        )}
        {detail.badges && <Badges clip={clip} facts={facts} />}
        {detail.duration && (
          <span
            className={cn(
              "ml-auto shrink-0 pl-1 mono-annotation",
              !isOff && "opacity-75",
            )}
          >
            {lengthLabel(clip.duration)}
          </span>
        )}
      </div>
      {hasSubtitle && detail.badges && (problem ?? subtitle) && (
        <p
          className={cn(
            "truncate text-caption",
            !isOff && !problem && "opacity-75",
          )}
        >
          {problem ?? subtitle}
        </p>
      )}
    </div>
  );
}

/** What was done to a clip that its picture does not tell. */
function Badges({ clip, facts }: { clip: Clip; facts: Facts }) {
  const speed = speedOf(clip);
  const marks: [IconName, string, boolean][] = [
    ["eye-off", "Turned off", !clip.enabled],
    [
      "speaker-off",
      "Silent",
      clip.sound.muted && facts.asset?.has_audio === true,
    ],
    ["loop", "Loops", clip.content.type === "media" && clip.content.loop],
    [
      "effect",
      clip.effects.length === 1 ? "1 effect" : `${clip.effects.length} effects`,
      clip.effects.length > 0,
    ],
  ];
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      {speed !== 1 && (
        <span className="mono-annotation">{Number(speed.toFixed(2))}x</span>
      )}
      {marks.map(
        ([icon, label, isOn]) =>
          isOn && (
            <Icon key={icon} name={icon} label={label} className="size-3" />
          ),
      )}
    </span>
  );
}

/** Where a clip's values change, as diamonds, and the moments of what made it that matter, as ticks. */
function Moments({
  clip,
  cues,
  scale,
  width,
}: {
  clip: Clip;
  cues: Cue[];
  scale: number;
  width: number;
}) {
  const inside = (t: number) => t >= 0 && t <= clip.duration;
  // Kept off the clip's edges, where half of each would be cut away.
  const at = (t: number) => Math.max(4, Math.min(width - 4, t * scale));
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {cues
        .filter((cue) => inside(cue.at))
        .map((cue) => (
          <span
            key={cue.id}
            className="absolute bottom-0 h-1.5 w-px bg-current"
            style={{ left: Math.round(cue.at * scale) }}
          />
        ))}
      {keyTimes(clip)
        .filter(inside)
        .map((t) => (
          <span
            key={t}
            className="absolute bottom-1 -ml-0.75 size-1.5 rotate-45 border border-on-pastel bg-panel"
            style={{ left: at(t) }}
          />
        ))}
    </span>
  );
}

/** The clips of a nested sequence, small. */
function Miniature({
  sequence,
  from,
  duration,
}: {
  sequence: Sequence;
  from: number;
  duration: number;
}) {
  const rows = [
    ...tracksOf(sequence, "visual").toReversed(),
    ...tracksOf(sequence, "audio"),
  ];
  const end = Math.min(from + duration, lengthOf(sequence));
  return (
    <svg
      aria-hidden
      viewBox={`${from} 0 ${duration} ${Math.max(1, rows.length)}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-4 bottom-1 h-[calc(100%-20px)] w-full"
    >
      {Object.entries(sequence.clips).map(([id, clip]) => {
        const row = rows.findIndex((track) => track.id === clip.track);
        const last = Math.min(end, endOf(clip));
        return (
          row >= 0 &&
          last > clip.start && (
            <rect
              key={id}
              x={clip.start}
              y={row + 0.15}
              width={last - clip.start}
              height={0.7}
              className="fill-current opacity-25"
              stroke="var(--panel)"
              strokeWidth={0}
            />
          )
        );
      })}
    </svg>
  );
}
