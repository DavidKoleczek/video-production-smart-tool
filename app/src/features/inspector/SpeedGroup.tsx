import { Segmented } from "@/components/ui/segmented";
import { ValueField } from "@/components/ui/value-field";
import type { Clip } from "@/connection/api";
import { editSequence } from "@/features/editor/changes";
import { SwitchRow } from "@/features/inspector/fields";
import { Group } from "@/features/inspector/Group";
import { ResetButton, Row, ROW_GRID } from "@/features/inspector/Row";
import {
  clipSlot,
  isChanged,
  useSlot,
  type Picked,
  type Slot,
} from "@/features/inspector/slots";
import {
  FIELD,
  MIXED,
  mixedLabel,
  rounded,
  shared,
} from "@/features/inspector/values";
import { useDocument } from "@/features/video/video";
import type { Value } from "@/timeline/animate";
import { setSpeed, speedOf } from "@/timeline/edits";
import { exactRate } from "@/timeline/time";

const PRESETS = ["0.5", "1", "2", "4"];

/** Every so many frames an animator draws a new picture, by the names they have for it. */
const DRAWN_ON = [
  { value: "1", label: "Ones" },
  { value: "2", label: "Twos" },
  { value: "3", label: "Threes" },
];
// How far a rate may be off, once it was written to a few decimals.
const SAME_RATE = 0.01;

const stepOf = ({ content }: Clip): number | null =>
  content.type === "sequence" ? null : content.step;

/** How fast a clip plays its file, and how often its picture changes. */
export function SpeedGroup({
  picked,
  isSeen,
  hasSpeed,
}: {
  picked: Picked;
  isSeen: boolean;
  hasSpeed: boolean;
}) {
  const { fps } = useDocument();
  const step = clipSlot(
    picked,
    "content.step",
    "Animate on",
    null,
    stepOf,
    (clip, value) => ({
      ...clip,
      content: { ...clip.content, step: value } as Clip["content"],
    }),
  );
  const loop = clipSlot(
    picked,
    "content.loop",
    "Loop the file",
    false,
    ({ content }) => content.type === "media" && content.loop,
    (clip, value) => ({
      ...clip,
      content: { ...clip.content, loop: value } as Clip["content"],
    }),
  );
  const stepState = useSlot(step);
  const loopState = useSlot(loop);
  const hasStep =
    isSeen &&
    (hasSpeed || picked.every(({ clip }) => clip.content.type === "generated"));
  if (!hasSpeed && !hasStep) {
    return null;
  }
  const speed = shared(picked.map(({ clip }) => speedOf(clip)));
  const speedChanged = hasSpeed && speed !== 1;
  const anyChanged =
    speedChanged ||
    (hasStep && isChanged(step)) ||
    (hasSpeed && isChanged(loop));
  const changeSpeed = (next: number, key: string | null) =>
    editSequence(
      "Change speed",
      (sequence, rules) =>
        picked.reduce(
          (current, { id }) => setSpeed(current, id, next, rules),
          sequence,
        ),
      key,
    );

  const summaryParts: string[] = [];
  if (speedChanged) {
    summaryParts.push(speed === MIXED ? "Mixed" : `${rounded(speed, 2)}x`);
  }
  if (hasStep && isChanged(step)) {
    const rate = exactRate(fps);
    if (typeof stepState.value === "number") {
      const named = DRAWN_ON.find(
        (each) =>
          Math.abs(rate / Number(each.value) - (stepState.value as number)) <
          SAME_RATE,
      );
      summaryParts.push(named?.label ?? `${rounded(stepState.value, 1)} fps`);
    } else if (stepState.value === MIXED) {
      summaryParts.push("Mixed");
    }
  }
  if (hasSpeed && isChanged(loop)) {
    summaryParts.push(loopState.value === MIXED ? "Loop (mixed)" : "Loop");
  }

  return (
    <Group
      name={hasSpeed ? "Speed" : "Frame step"}
      defaultOpen={anyChanged}
      summary={summaryParts.length > 0 ? summaryParts.join(" · ") : undefined}
      slots={[...(hasStep ? [step] : []), ...(hasSpeed ? [loop] : [])]}
      changed={speedChanged}
      onReset={speedChanged ? () => changeSpeed(1, null) : undefined}
    >
      {hasSpeed && (
        <Speed picked={picked} speed={speed} onChange={changeSpeed} />
      )}
      {hasStep && <StepRow slot={step} />}
      {hasSpeed && <SwitchRow slot={loop} />}
    </Group>
  );
}

function Speed({
  picked,
  speed,
  onChange,
}: {
  picked: Picked;
  speed: number | typeof MIXED;
  onChange: (next: number, key: string | null) => void;
}) {
  const isNormal = speed === 1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className={ROW_GRID}>
        <ValueField
          label="Speed"
          value={speed === MIXED ? 1 : rounded(speed, 3)}
          mixed={speed === MIXED}
          min={0.05}
          max={100}
          softMin={0.05}
          softMax={4}
          origin={1}
          step={0.05}
          precision={3}
          unit="x"
          onReset={!isNormal ? () => onChange(1, null) : undefined}
          onChange={(next) =>
            onChange(next, `speed:${picked.map(({ id }) => id).join()}`)
          }
          className={FIELD}
        />
        <span />
        {!isNormal ? (
          <ResetButton label="Speed" onClick={() => onChange(1, null)} />
        ) : (
          <span />
        )}
      </div>
      <div className={ROW_GRID}>
        <Segmented
          label="Usual speeds"
          size="sm"
          full
          value={
            speed !== MIXED && PRESETS.includes(String(speed))
              ? String(speed)
              : null
          }
          onChange={(next) => onChange(Number(next), null)}
          options={PRESETS.map((value) => ({ value, label: `${value}x` }))}
          className="*:min-w-0 *:px-1"
        />
        <span />
        <span />
      </div>
    </div>
  );
}

function StepRow({ slot }: { slot: Slot }) {
  const { fps } = useDocument();
  const { value } = useSlot(slot);
  const rate = exactRate(fps);
  const every =
    value === null
      ? "1"
      : typeof value === "number"
        ? DRAWN_ON.find(
            (each) => Math.abs(rate / Number(each.value) - value) < SAME_RATE,
          )?.value
        : undefined;
  return (
    <Row
      slots={[slot]}
      label={slot.label}
      wide
      aside={
        mixedLabel(value) ??
        (isChanged(slot) ? `${rounded(value as number, 2)} fps` : undefined)
      }
    >
      <div title="How often its picture changes. Its place on the frame still moves with every frame.">
        <Segmented
          label="Animate on"
          size="sm"
          full
          value={every ?? null}
          onChange={(next) =>
            slot.change(() =>
              next === "1" ? null : (rounded(rate / Number(next), 6) as Value),
            )
          }
          options={DRAWN_ON}
          className="*:min-w-0 *:px-1"
        />
      </div>
    </Row>
  );
}
