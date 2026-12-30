import { Segmented, type SegmentedOption } from "@/components/ui/segmented";
import { Select, type SelectItem } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ValueField } from "@/components/ui/value-field";
import { Row } from "@/features/inspector/Row";
import {
  isChanged,
  resetSlots,
  useSlot,
  type Slot,
} from "@/features/inspector/slots";
import {
  COMPACT_FIELD,
  decimalsOf,
  FIELD,
  MIXED,
  mixedLabel,
  rounded,
} from "@/features/inspector/values";
import { useDocument } from "@/features/video/video";
import { cn } from "@/lib/utils";
import { withValueAt } from "@/timeline/animate";
import {
  frameLength,
  onFrame,
  parseTime,
  settled,
  timecode,
} from "@/timeline/time";

type NumberProps = {
  slot: Slot;
  label?: string;
  unit?: string;
  /** How many of what shows make one of what is kept, such as 100 for a fraction that shows as percent. */
  factor?: number;
  min?: number;
  max?: number;
  softMin?: number;
  softMax?: number;
  origin?: number;
  step?: number;
  /** Decimals it shows and keeps, where not two more than a step has. */
  precision?: number;
  bar?: boolean;
  format?: (value: number) => string;
  parse?: (text: string) => number | null;
  className?: string;
};

/** A number at the playhead. Changing one that has keys sets the one there, or makes it. */
export function NumberField({
  slot,
  label = slot.label,
  factor = 1,
  min = -Infinity,
  max = Infinity,
  step = 1,
  precision = decimalsOf(step) + 2,
  className,
  ...field
}: NumberProps) {
  const { value, animated, isHere } = useSlot(slot);
  const number = typeof value === "number" ? value * factor : 0;
  const changed = isChanged(slot);
  return (
    <ValueField
      {...field}
      label={label}
      // What it is between two keys has no end of decimals; what was typed is shown as it was.
      value={rounded(number, animated ? decimalsOf(step) : precision)}
      mixed={value === MIXED}
      disabled={!isHere}
      min={min}
      max={max}
      step={step}
      precision={precision}
      onReset={changed ? () => resetSlots([slot], label) : undefined}
      onChange={(next) =>
        slot.change(
          (before, t) => withValueAt(before, t, settled(next / factor)),
          { key: slot.key },
        )
      }
      className={cn(FIELD, className)}
    />
  );
}

export function NumberRow({
  keyed = false,
  ...field
}: NumberProps & { keyed?: boolean }) {
  const { slot, label = slot.label } = field;
  return (
    <Row slots={[slot]} label={label} keyed={keyed}>
      <NumberField {...field} />
    </Row>
  );
}

/** A choice of a few, side by side under its label. */
export function ChoiceRow<Value extends string>({
  slot,
  options,
}: {
  slot: Slot;
  options: SegmentedOption<Value>[];
}) {
  const { value } = useSlot(slot);
  return (
    <Row slots={[slot]} label={slot.label} wide aside={mixedLabel(value)}>
      <Segmented
        label={slot.label}
        size="sm"
        full
        value={value === MIXED ? null : (value as Value)}
        onChange={(next) => slot.change(() => next)}
        options={options}
        className="*:min-w-0 *:px-1"
      />
    </Row>
  );
}

/** A choice from a list, in a field like any other. */
export function SelectRow<Value extends string>({
  slot,
  items,
}: {
  slot: Slot;
  items: SelectItem<Value>[];
}) {
  const { value } = useSlot(slot);
  const known = items.some((item) => item.value === value);
  return (
    <Row slots={[slot]} label={slot.label}>
      <Select
        inline
        label={slot.label}
        // One it no longer has still says what it is.
        value={known ? (value as Value) : null}
        placeholder={value === MIXED ? "Mixed" : String(value)}
        onChange={(next) => slot.change(() => next)}
        items={items}
        className="h-7 px-2"
      />
    </Row>
  );
}

export function SwitchRow({ slot }: { slot: Slot }) {
  const { value } = useSlot(slot);
  return (
    <Row slots={[slot]} label={slot.label}>
      <SwitchLine
        label={value === MIXED ? `${slot.label} (mixed)` : slot.label}
        checked={value === true}
        onChange={(next) => slot.change(() => next)}
      />
    </Row>
  );
}

/** A switch across a row, its label aligned with the fields around it and hoverable across its full width. */
export function SwitchLine({
  label,
  tag,
  checked,
  onChange,
}: {
  label: string;
  tag?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Switch
      checked={checked}
      onChange={onChange}
      className="h-7 w-full min-w-0 shrink flex-row-reverse justify-between rounded-sm px-2 transition-colors hover:bg-hover"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {tag && (
          <span className="shrink-0 mono-annotation text-ink-muted">{tag}</span>
        )}
        <span className="truncate">{label}</span>
      </span>
    </Switch>
  );
}

/** A moment or a length as a timecode, to type or to step by a frame. */
export function TimeField({
  label,
  value,
  min = 0,
  max = Infinity,
  compact = false,
  onChange,
  onDone,
  disabled,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  compact?: boolean;
  onChange: (value: number) => void;
  onDone?: () => void;
  disabled?: boolean;
}) {
  const { fps } = useDocument();
  return (
    <ValueField
      label={label}
      value={value}
      min={min}
      max={max}
      step={frameLength(fps)}
      precision={6}
      bar={false}
      disabled={disabled}
      format={(time) => timecode(time, fps)}
      parse={(text) => parseTime(text, fps)}
      onChange={(next) => onChange(onFrame(next, fps))}
      onDone={onDone}
      className={compact ? COMPACT_FIELD : FIELD}
    />
  );
}
