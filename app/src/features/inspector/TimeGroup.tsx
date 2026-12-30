import type { Clip, Sequence } from "@/connection/api";
import { rulesNow } from "@/features/editor/changes";
import { editor } from "@/features/editor/editor";
import { TimeField } from "@/features/inspector/fields";
import { Group } from "@/features/inspector/Group";
import { drag, drop, useDocument } from "@/features/video/video";
import {
  moveClips,
  slipClip,
  speedOf,
  trimClip,
  withSequence,
  type Rules,
} from "@/timeline/edits";
import { endOf, timecode } from "@/timeline/time";

/**
 * Where a clip is and which part of its source it plays. Dragged, each is worked out from where the clip was, since
 * one that is moved past another would otherwise be pushed to the next track on the way and stay there.
 */
export function TimeGroup({
  id,
  clip,
  hasPart,
}: {
  id: string;
  clip: Clip;
  /** Whether what it plays has a length of its own, of which the clip can show another part. */
  hasPart: boolean;
}) {
  const { fps } = useDocument();
  const { content, start, duration } = clip;
  const speed = speedOf(clip);
  const from = content.source_in;
  const ends = endOf(clip);

  const show = (
    change: (sequence: Sequence, rules: Rules, clip: Clip) => Sequence,
  ) => {
    const { sequence } = editor.get();
    const rules = rulesNow();
    drag((document) =>
      withSequence(document, sequence, (before) =>
        change(before, rules, before.clips[id]),
      ),
    );
  };
  const trimTo = (end: number) =>
    show((sequence, rules) => trimClip(sequence, id, "end", end, rules));

  return (
    <Group name="Time">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 px-0.5 text-caption text-ink-muted">
          <span>On timeline</span>
          <span className="mono-annotation">ends {timecode(ends, fps)}</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 @min-[17.5rem]:grid-cols-2">
          <TimeField
            label="Start"
            value={start}
            compact
            onChange={(next) =>
              show((sequence, rules, before) =>
                moveClips(
                  sequence,
                  [id],
                  { seconds: next - before.start, tracks: 0, kind: "visual" },
                  rules,
                ),
              )
            }
            onDone={() => drop("Move clip")}
          />
          <TimeField
            label="Length"
            value={duration}
            compact
            onChange={(next) => trimTo(start + next)}
            onDone={() => drop("Change the clip's length")}
          />
        </div>
      </div>
      {hasPart && (
        <div className="flex flex-col gap-1 pt-0.5">
          <span className="px-0.5 text-caption text-ink-muted">In source</span>
          <div className="grid grid-cols-1 gap-1.5 @min-[17.5rem]:grid-cols-2">
            <TimeField
              label="In"
              value={from}
              compact
              onChange={(next) =>
                show((sequence, rules, before) =>
                  slipClip(
                    sequence,
                    id,
                    (next - before.content.source_in) / speed,
                    rules,
                  ),
                )
              }
              onDone={() => drop("Change what the clip shows")}
            />
            <TimeField
              label="Out"
              value={from + (ends - start) * speed}
              compact
              onChange={(next) => trimTo(start + (next - from) / speed)}
              onDone={() => drop("Change the clip's length")}
            />
          </div>
        </div>
      )}
    </Group>
  );
}
