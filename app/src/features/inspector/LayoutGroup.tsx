import { ValueField } from "@/components/ui/value-field";
import {
  ChoiceRow,
  NumberField,
  NumberRow,
  SelectRow,
} from "@/features/inspector/fields";
import { Group } from "@/features/inspector/Group";
import { Row } from "@/features/inspector/Row";
import {
  isChanged,
  layoutSlot,
  useSlot,
  type Picked,
} from "@/features/inspector/slots";
import { COMPACT_FIELD, MIXED, rounded } from "@/features/inspector/values";
import { useDocument } from "@/features/video/video";

const BLENDS = [
  { value: "normal", label: "Normal" },
  { value: "multiply", label: "Multiply" },
  { value: "darken", label: "Darken" },
  { value: "screen", label: "Screen" },
  { value: "lighten", label: "Lighten" },
  { value: "plus-lighter", label: "Add" },
  { value: "overlay", label: "Overlay" },
  { value: "soft-light", label: "Soft light" },
  { value: "hard-light", label: "Hard light" },
  { value: "difference", label: "Difference" },
];

const FIT_OPTIONS = [
  { value: "contain", label: "Fit" },
  { value: "cover", label: "Fill" },
  { value: "fill", label: "Stretch" },
];

const SIDES = ["Top", "Right", "Bottom", "Left"];
// A crop leaves something of the picture on each side.
const MOST_CROP = 95;

/** Where a clip's picture sits on the canvas and how it fits, scales, and rotates. */
export function TransformGroup({ picked }: { picked: Picked }) {
  const { canvas } = useDocument();
  const x = layoutSlot(picked, "x", "X");
  const y = layoutSlot(picked, "y", "Y");
  const scale = layoutSlot(picked, "scale", "Scale");
  const rotation = layoutSlot(picked, "rotation", "Rotation");
  const fit = layoutSlot(picked, "fit", "Fit");
  // Fit only changes how media frames map to the canvas; generated and sequence clips always match the canvas.
  const showFit =
    picked.every(({ clip }) => clip.content.type === "media") || isChanged(fit);

  const scaleState = useSlot(scale);
  const rotationState = useSlot(rotation);
  const fitState = useSlot(fit);
  const summaryParts: string[] = [];
  if (
    isChanged(scale) &&
    typeof scaleState.value === "number" &&
    scaleState.value !== 1
  ) {
    summaryParts.push(`${rounded(scaleState.value * 100, 0)}%`);
  }
  if (
    isChanged(rotation) &&
    typeof rotationState.value === "number" &&
    rotationState.value !== 0
  ) {
    summaryParts.push(`${rounded(rotationState.value, 0)}°`);
  }
  if (showFit && isChanged(fit) && typeof fitState.value === "string") {
    const match = FIT_OPTIONS.find((each) => each.value === fitState.value);
    if (match) {
      summaryParts.push(match.label);
    }
  }

  const place = {
    unit: "px",
    precision: 0,
    bar: false,
    className: COMPACT_FIELD,
  };
  return (
    <Group
      name="Transform"
      summary={summaryParts.length > 0 ? summaryParts.join(" · ") : undefined}
      slots={[x, y, scale, rotation, ...(showFit ? [fit] : [])]}
    >
      <Row slots={[x, y]} label="Position" keyed>
        <NumberField {...place} slot={x} factor={canvas.width} />
        <NumberField {...place} slot={y} factor={canvas.height} />
      </Row>
      <NumberRow
        slot={scale}
        keyed
        factor={100}
        min={1}
        softMin={0}
        softMax={200}
        origin={100}
        unit="%"
      />
      <NumberRow
        slot={rotation}
        keyed
        softMin={-180}
        softMax={180}
        origin={0}
        unit="°"
      />
      {showFit && <ChoiceRow slot={fit} options={FIT_OPTIONS} />}
    </Group>
  );
}

/** How a clip's picture blends over what is underneath it. */
export function CompositingGroup({ picked }: { picked: Picked }) {
  const opacity = layoutSlot(picked, "opacity", "Opacity");
  const blend = layoutSlot(picked, "blend", "Blend");
  const opacityState = useSlot(opacity);
  const blendState = useSlot(blend);
  const summaryParts: string[] = [];
  if (isChanged(opacity)) {
    summaryParts.push(
      typeof opacityState.value === "number"
        ? `${rounded(opacityState.value * 100, 0)}%`
        : "Mixed",
    );
  }
  if (isChanged(blend)) {
    if (blendState.value === MIXED) {
      summaryParts.push("Mixed");
    } else {
      const match = BLENDS.find((each) => each.value === blendState.value);
      summaryParts.push(match?.label ?? String(blendState.value));
    }
  }
  return (
    <Group
      name="Compositing"
      summary={summaryParts.length > 0 ? summaryParts.join(" · ") : undefined}
      slots={[opacity, blend]}
    >
      <NumberRow slot={opacity} keyed factor={100} min={0} max={100} unit="%" />
      <SelectRow slot={blend} items={BLENDS} />
    </Group>
  );
}

/** What is trimmed off each edge of a clip's picture. */
export function CropGroup({ picked }: { picked: Picked }) {
  const crop = layoutSlot(picked, "crop", "Crop");
  const { value } = useSlot(crop);
  const changed = isChanged(crop);
  const sides = value === MIXED ? null : (value as number[]);
  const summary =
    sides === null
      ? "Mixed"
      : sides.every((each) => each === 0)
        ? undefined
        : sides.map((each) => `${rounded(each * 100, 0)}%`).join(" · ");

  const setSide = (index: number, next: number) =>
    crop.change(
      (before) => (before as number[]).with(index, rounded(next / 100, 4)),
      { key: crop.key },
    );

  return (
    <Group name="Crop" defaultOpen={changed} summary={summary} slots={[crop]}>
      <div className="grid grid-cols-2 gap-1.5">
        {SIDES.map((side, index) => {
          const current = rounded((sides?.[index] ?? 0) * 100, 1);
          return (
            <ValueField
              key={side}
              label={side}
              value={current}
              mixed={sides === null}
              min={0}
              max={MOST_CROP}
              precision={1}
              unit="%"
              onChange={(next) => setSide(index, next)}
              onReset={current !== 0 ? () => setSide(index, 0) : undefined}
              className={COMPACT_FIELD}
            />
          );
        })}
      </div>
    </Group>
  );
}
