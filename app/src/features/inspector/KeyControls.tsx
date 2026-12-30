import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import { playhead } from "@/features/editor/editor";
import { say } from "@/features/editor/ui";
import { EaseButton } from "@/features/inspector/EaseButton";
import {
  isOn,
  oneChange,
  still,
  timeIn,
  type Slot,
} from "@/features/inspector/slots";
import { pause, seek } from "@/features/stage/stage";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  isAnimated,
  keyAt,
  keyBefore,
  valueAt,
  withEase,
  withKey,
  withoutKey,
  type Ease,
} from "@/timeline/animate";

// Closer than this to a key is on it.
const SAME_MOMENT = 0.0005;

const hasKey = ({ parts }: Slot, at: number): boolean =>
  parts.some(
    ({ value, span }) =>
      isOn(span, at) && keyAt(value, timeIn(span, at)) !== undefined,
  );

/** Put a key at the playhead for each of `slots`, or take away the one that is there. */
function toggleKey(slots: Slot[], label: string) {
  const at = playhead.get();
  if (!slots.every(({ parts }) => parts.every(({ span }) => isOn(span, at)))) {
    say("Put the playhead on the clip to change this over time.");
    return;
  }
  pause();
  const isThere = slots.some((slot) => hasKey(slot, at));
  const key = oneChange();
  const name = label.toLowerCase();
  for (const slot of slots) {
    slot.change(
      (value, t) =>
        isThere ? withoutKey(value, t) : withKey(value, t, valueAt(value, t)),
      {
        label: isThere ? `Remove a key of ${name}` : `Add a key to ${name}`,
        key,
      },
    );
  }
}

/** The diamond of a value: hollow, and filled while the playhead is on one of its keys. */
export function KeyButton({ slots, label }: { slots: Slot[]; label: string }) {
  const animated = slots.some(({ parts }) =>
    parts.some(({ value }) => isAnimated(value)),
  );
  const isThere = useStore(
    still,
    (at) => animated && slots.some((slot) => hasKey(slot, at)),
  );
  const does = isThere
    ? "Remove this key"
    : animated
      ? "Add a key here"
      : "Animate over time";
  return (
    <Tooltip content={does}>
      <button
        type="button"
        aria-label={`${does}: ${label.toLowerCase()}`}
        aria-pressed={isThere}
        onClick={() => toggleKey(slots, label)}
        className={cn(
          "grid size-5 cursor-default place-items-center rounded-sm hover:bg-hover focus-visible:focus-ring focus-visible:outline-none",
          animated ? "text-accent-ink" : "text-ink-muted/60 hover:text-ink",
        )}
      >
        <Icon name={isThere ? "key-filled" : "key"} className="size-3.5" />
      </button>
    </Tooltip>
  );
}

/** Under a value that changes over time: the way to its keys, and how it goes on from here. */
export function KeyLine({ slots, label }: { slots: Slot[]; label: string }) {
  const at = useStore(still);
  const parts = slots.flatMap((slot) => slot.parts);
  const [{ span }] = parts;
  if (slots[0].parts.length > 1) {
    return (
      <p className="mt-1 ml-0.5 flex h-5 items-center border-l-2 border-accent-ink/40 pl-2 text-caption text-ink-muted">
        Changes over time
      </p>
    );
  }
  const now = timeIn(span, at);
  const isHere = isOn(span, at);
  const times = [
    ...new Set(
      parts.flatMap(({ value }) =>
        isAnimated(value) ? value.$keys.map(({ t }) => t) : [],
      ),
    ),
  ].sort((a, b) => a - b);
  const isAt = (t: number) => isHere && Math.abs(t - now) < SAME_MOMENT;
  const index = times.findIndex(isAt);
  // From off the clip, the nearest key is a way back onto it.
  const before = times.findLast((t) => span.start + t < at - SAME_MOMENT);
  const after = times.find((t) => span.start + t > at + SAME_MOMENT);
  const current = parts
    .map(({ value }) => keyBefore(value, now))
    .find((key) => key !== undefined);
  const goes = current !== undefined && after !== undefined && isHere;

  const setEase = (ease: Ease, key: string | null) => {
    const joined = key ?? oneChange();
    for (const slot of slots) {
      slot.change((value, t) => withEase(value, t, ease), {
        label: `Change how ${label.toLowerCase()} goes on`,
        key: joined,
      });
    }
  };
  return (
    <div className="mt-1 ml-0.5 flex h-6 items-center gap-0.5 border-l-2 border-accent-ink/40 pl-1 text-ink-muted">
      <Jump
        label={`Previous key of ${label.toLowerCase()}`}
        way="back"
        to={before === undefined ? null : span.start + before}
      />
      <Jump
        label={`Next key of ${label.toLowerCase()}`}
        way="on"
        to={after === undefined ? null : span.start + after}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate pl-1 text-caption",
          index >= 0 && "font-medium text-accent-ink",
        )}
      >
        {!isHere
          ? "Playhead is off clip"
          : index >= 0
            ? `Key ${index + 1} of ${times.length}`
            : times.length === 1
              ? "1 key"
              : `${times.length} keys`}
      </span>
      {goes && (
        <EaseButton
          ease={current.ease}
          label={label}
          onChange={(ease, live) =>
            setEase(ease, live ? `${slots[0].key}.ease` : null)
          }
        />
      )}
    </div>
  );
}

function Jump({
  label,
  way,
  to,
}: {
  label: string;
  way: "back" | "on";
  to: number | null;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={to === null}
      onClick={() => {
        if (to !== null) {
          pause();
          seek(to);
        }
      }}
      className="grid size-5 cursor-default place-items-center rounded-sm hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none disabled:bg-transparent disabled:text-ink-faint"
    >
      <Icon
        name="chevron"
        className={cn("size-3.5", way === "back" ? "rotate-90" : "-rotate-90")}
      />
    </button>
  );
}
