import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ValueField } from "@/components/ui/value-field";
import type { Transition } from "@/connection/api";
import { editSequence, knownNow } from "@/features/editor/changes";
import { clearSelection, select, useSequence } from "@/features/editor/editor";
import { Body, Group } from "@/features/inspector/Group";
import { Head, HeadTitle } from "@/features/inspector/Head";
import { ParamList } from "@/features/inspector/ParamRow";
import { ResetButton } from "@/features/inspector/Row";
import { paramSlot, timeIn, type Host } from "@/features/inspector/slots";
import { FIELD, rounded } from "@/features/inspector/values";
import { useComponents } from "@/features/library/components";
import { useDocument } from "@/features/video/video";
import { CommandButton } from "@/shell/TopBar";
import { transitionSpan, updateTransition } from "@/timeline/edits";
import { nameOf, trackTag } from "@/timeline/labels";
import { frameLength, lengthLabel } from "@/timeline/time";

const LONGEST_SLIDER = 3;
const DEFAULT_LENGTH = 0.5;
const LENGTH_PRESETS = [0.25, 0.5, 1, 2];

const FIELD_RESET_GRID =
  "grid grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-1";

/** How one clip gives way to the next: with what, for how long, and on which side of the cut. */
export function TransitionPart({ id }: { id: string }) {
  const sequence = useSequence();
  const { fps } = useDocument();
  const { components } = useComponents();
  const transition = sequence.transitions[id];
  if (!transition) {
    return null;
  }
  const { left, right, component: ref, duration, align, params } = transition;
  const component = components.get(ref);
  const change = (
    label: string,
    next: Partial<Transition>,
    key: string | null = null,
  ) =>
    editSequence(
      label,
      (current) => updateTransition(current, id, next),
      key && `${key}:${id}`,
    );
  const span = {
    start: transitionSpan(sequence, transition)?.from ?? 0,
    duration,
  };
  const host: Host = {
    key: `transition:${id}`,
    parts: [{ params, span }],
    change: (label, make, key) =>
      editSequence(
        label,
        (current) =>
          updateTransition(current, id, {
            params: make(current.transitions[id]?.params ?? {}, timeIn(span)),
          }),
        key,
      ),
  };
  const longest = Math.min(
    ...[left, right].flatMap((side) =>
      side !== null && side in sequence.clips
        ? sequence.clips[side].duration
        : [],
    ),
  );
  const minLength = rounded(frameLength(fps), 3);
  const maxLength = rounded(longest, 3);
  const usualLength = Math.min(
    maxLength,
    Math.max(minLength, component?.duration ?? DEFAULT_LENGTH),
  );
  const lengthChanged = Math.abs(duration - usualLength) > 0.001;
  const hasAlign = left !== null && right !== null;
  const alignChanged = hasAlign && align !== "center";
  const transitionChanged = lengthChanged || alignChanged;
  const presets = LENGTH_PRESETS.filter(
    (seconds) => seconds >= minLength && seconds <= maxLength,
  );
  const matchedPreset = presets.find(
    (seconds) => Math.abs(seconds - duration) < 0.001,
  );

  const known = knownNow();
  const clipOf = (side: string | null) =>
    side !== null && side in sequence.clips ? sequence.clips[side] : null;
  const leftClip = clipOf(left);
  const rightClip = clipOf(right);
  const hostTrack = sequence.tracks.find(
    (track) => track.id === (leftClip ?? rightClip)?.track,
  );
  const nameOfSide = (side: string | null) =>
    known && side !== null && side in sequence.clips
      ? nameOf(sequence.clips[side], known)
      : null;
  const leftName = nameOfSide(left);
  const rightName = nameOfSide(right);
  const subtitleParts: string[] = [];
  if (leftName && rightName) {
    subtitleParts.push(`${leftName} to ${rightName}`);
  } else if (rightName) {
    subtitleParts.push(`Fade in on ${rightName}`);
  } else if (leftName) {
    subtitleParts.push(`Fade out from ${leftName}`);
  }
  subtitleParts.push(lengthLabel(duration));

  const kinds = [...components.values()]
    .filter(({ kind, problem }) => kind === "transition" && problem === null)
    .sort((a, b) => a.title.localeCompare(b.title));

  return (
    <>
      <Head
        icon="transition"
        kind="Transition"
        tone="neutral"
        tag={hostTrack ? trackTag(hostTrack, sequence.tracks) : undefined}
        subtitle={subtitleParts.join(" · ")}
        onClear={clearSelection}
        aside={<CommandButton name="remove" icon="delete" />}
      >
        <HeadTitle>{component?.title ?? ref}</HeadTitle>
      </Head>
      <Body key={id}>
        <Group
          name="Transition"
          changed={transitionChanged}
          onReset={
            transitionChanged
              ? () =>
                  change("Reset transition", {
                    duration: usualLength,
                    ...(hasAlign ? { align: "center" } : {}),
                  })
              : undefined
          }
        >
          <div className={FIELD_RESET_GRID}>
            <Select
              inline
              label="Kind"
              value={component ? ref : null}
              placeholder={ref}
              onChange={(next) =>
                // What was set on the last one means nothing to another.
                change("Change transition", { component: next, params: {} })
              }
              items={kinds.map(({ ref: value, title, category }) => ({
                value,
                label: title,
                group: category ?? undefined,
              }))}
              className="h-7 px-2"
            />
            <span />
          </div>
          <div className={FIELD_RESET_GRID}>
            <ValueField
              label="Length"
              value={rounded(duration, 3)}
              min={minLength}
              max={maxLength}
              softMin={0}
              softMax={Math.min(longest, LONGEST_SLIDER)}
              step={0.05}
              precision={3}
              unit="s"
              onReset={
                lengthChanged
                  ? () =>
                      change("Reset transition length", {
                        duration: usualLength,
                      })
                  : undefined
              }
              onChange={(next) =>
                change(
                  "Change the transition's length",
                  { duration: next },
                  "transition-length",
                )
              }
              className={FIELD}
            />
            {lengthChanged ? (
              <ResetButton
                label="Length"
                onClick={() =>
                  change("Reset transition length", { duration: usualLength })
                }
              />
            ) : (
              <span />
            )}
          </div>
          {presets.length >= 2 && (
            <div className={FIELD_RESET_GRID}>
              <Segmented
                label="Usual lengths"
                size="sm"
                full
                value={
                  matchedPreset !== undefined ? String(matchedPreset) : null
                }
                onChange={(next) =>
                  change("Change the transition's length", {
                    duration: Number(next),
                  })
                }
                options={presets.map((seconds) => ({
                  value: String(seconds),
                  label: `${seconds}s`,
                }))}
                className="*:min-w-0 *:px-1"
              />
              <span />
            </div>
          )}
          {hasAlign && (
            <div className="flex flex-col gap-1 pt-0.5">
              <div className={FIELD_RESET_GRID}>
                <span className="px-0.5 text-label text-ink-muted">
                  Position on cut
                </span>
                {alignChanged ? (
                  <ResetButton
                    label="Position on cut"
                    onClick={() =>
                      change("Center transition", { align: "center" })
                    }
                  />
                ) : (
                  <span />
                )}
              </div>
              <div className={FIELD_RESET_GRID}>
                <Segmented
                  label="Position on cut"
                  size="sm"
                  full
                  value={align}
                  onChange={(next) =>
                    change("Move transition", { align: next })
                  }
                  options={[
                    { value: "end", label: "Before" },
                    { value: "center", label: "Centered" },
                    { value: "start", label: "After" },
                  ]}
                  className="*:min-w-0 *:px-1"
                />
                <span />
              </div>
            </div>
          )}
        </Group>
        {component && component.params.length > 0 && (
          <Group
            name="Settings"
            slots={component.params.map((parameter) =>
              paramSlot(host, parameter),
            )}
          >
            <ParamList host={host} component={component} />
          </Group>
        )}
        <Group name="Cut">
          <div className="flex flex-col gap-0.5">
            <SideLink
              label="From"
              name={leftName}
              empty="None (fade in)"
              clipId={left}
            />
            <SideLink
              label="To"
              name={rightName}
              empty="None (fade out)"
              clipId={right}
            />
          </div>
        </Group>
      </Body>
    </>
  );
}

function SideLink({
  label,
  name,
  empty,
  clipId,
}: {
  label: string;
  name: string | null;
  empty: string;
  clipId: string | null;
}) {
  return (
    <div className="flex h-6 items-center justify-between gap-3 px-0.5">
      <span className="shrink-0 text-label text-ink-muted">{label}</span>
      {name && clipId ? (
        <button
          type="button"
          onClick={() => select("clips", [clipId])}
          title={`Inspect ${name}`}
          className="min-w-0 truncate rounded-sm px-1 text-right mono-value text-accent-ink hover:bg-hover focus-visible:focus-ring focus-visible:outline-none"
        >
          {name}
        </button>
      ) : (
        <span className="min-w-0 truncate text-caption text-ink-muted">
          {empty}
        </span>
      )}
    </div>
  );
}
