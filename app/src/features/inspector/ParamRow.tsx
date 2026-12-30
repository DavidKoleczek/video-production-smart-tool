import { useEffect, useRef, useState } from "react";

import { Input, Textarea } from "@/components/ui/field";
import type { Component, JsonValue, Parameter } from "@/connection/api";
import { AssetField } from "@/features/inspector/AssetField";
import { ColorField } from "@/features/inspector/ColorField";
import { takeWanted, wanted } from "@/features/inspector/focus";
import {
  ChoiceRow,
  NumberRow,
  SelectRow,
  SwitchRow,
} from "@/features/inspector/fields";
import { Row } from "@/features/inspector/Row";
import {
  paramSlot,
  useSlot,
  type Host,
  type Slot,
} from "@/features/inspector/slots";
import {
  fitsSideBySide,
  grouped,
  MIXED,
  mixedLabel,
  parseJson,
  rangeOf,
} from "@/features/inspector/values";
import { cn } from "@/lib/utils";
import { withValueAt } from "@/timeline/animate";
import { isSame } from "@/timeline/merge";

/** The control for one parameter, made from what its component's manifest says of it and nothing else. */
export function ParamRow({
  host,
  parameter,
  words = null,
}: {
  host: Host;
  parameter: Parameter;
  /** The clip whose words this is, when it is, which a double-click on the frame comes to. */
  words?: string | null;
}) {
  const slot = paramSlot(host, parameter);
  return (
    <div title={parameter.description ?? undefined}>
      <Control slot={slot} parameter={parameter} words={words} />
    </div>
  );
}

function Control({
  slot,
  parameter,
  words,
}: {
  slot: Slot;
  parameter: Parameter;
  words: string | null;
}) {
  const { type, unit, animatable, multiline, choices, accepts } = parameter;
  switch (type) {
    case "number":
      return (
        <NumberRow
          slot={slot}
          keyed={animatable}
          unit={unit ?? undefined}
          {...rangeOf(parameter)}
        />
      );
    case "bool":
      return <SwitchRow slot={slot} />;
    case "choice":
      return fitsSideBySide(choices) ? (
        <ChoiceRow slot={slot} options={choices} />
      ) : (
        <SelectRow slot={slot} items={choices} />
      );
    case "color":
      return <ColorRow slot={slot} keyed={animatable} />;
    case "text":
      return <TextRow slot={slot} multiline={multiline} words={words} />;
    case "asset":
      return <AssetRow slot={slot} accepts={accepts} />;
    default:
      return <JsonRow slot={slot} />;
  }
}

function ColorRow({ slot, keyed }: { slot: Slot; keyed: boolean }) {
  const { value, isHere } = useSlot(slot);
  return (
    <Row slots={[slot]} label={slot.label} keyed={keyed}>
      <ColorField
        label={slot.label}
        value={value === MIXED ? null : String(value)}
        disabled={!isHere}
        onChange={(color) =>
          slot.change((before, t) => withValueAt(before, t, color), {
            key: slot.key,
          })
        }
      />
    </Row>
  );
}

function AssetRow({
  slot,
  accepts,
}: {
  slot: Slot;
  accepts: Parameter["accepts"];
}) {
  const { value } = useSlot(slot);
  return (
    <Row slots={[slot]} label={slot.label}>
      <AssetField
        label={slot.label}
        value={typeof value === "string" ? value : ""}
        placeholder={mixedLabel(value)}
        accepts={accepts}
        clears={slot.usual === null || slot.usual === ""}
        onChange={(path) => slot.change(() => path ?? slot.usual)}
      />
    </Row>
  );
}

const TEXT = "rounded-sm px-2 text-label font-normal";

function TextRow({
  slot,
  multiline,
  words,
}: {
  slot: Slot;
  multiline: boolean;
  words: string | null;
}) {
  const { value } = useSlot(slot);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  // Asked for by the monitor, perhaps before this was on screen.
  useEffect(() => {
    const go = () => {
      if (words !== null && takeWanted(words)) {
        field.current?.focus();
        field.current?.select();
      }
    };
    go();
    return wanted.subscribe(go);
  }, [words]);

  const shared = {
    ref: field,
    "aria-label": slot.label,
    value: value === MIXED ? "" : String(value ?? ""),
    placeholder: mixedLabel(value),
    onChange: (event: { target: { value: string } }) =>
      slot.change(() => event.target.value, { key: slot.key }),
  };
  return (
    <Row slots={[slot]} label={slot.label} wide>
      {multiline ? (
        <Textarea
          {...shared}
          rows={2}
          className={cn(
            TEXT,
            "block field-sizing-content max-h-40 min-h-14 resize-none py-1.5",
          )}
        />
      ) : (
        <Input {...shared} className={cn(TEXT, "h-7")} />
      )}
    </Row>
  );
}

// What was typed and is not JSON yet, by what it is for, so looking at another clip does not lose it.
const drafts = new Map<string, string>();

/** A value with no control of its own, as the text it is written in. */
function JsonRow({ slot }: { slot: Slot }) {
  const { value } = useSlot(slot);
  const [typed, setTyped] = useState(() => drafts.get(slot.key) ?? null);
  const written =
    value === MIXED ? "" : JSON.stringify(value, null, 2).replace(/\n$/, "");
  const read = typed === null ? null : parseJson(typed);
  // Typed text goes on showing while it means what is kept, however it is laid out.
  const isOwn =
    read !== null && ("problem" in read || isSame(read.value, value));

  const change = (text: string) => {
    setTyped(text);
    const next = parseJson(text);
    if ("problem" in next) {
      drafts.set(slot.key, text);
    } else {
      drafts.delete(slot.key);
      slot.change(() => next.value as JsonValue, { key: slot.key });
    }
  };
  const problem = read && "problem" in read ? read.problem : null;
  return (
    <Row slots={[slot]} label={slot.label} wide aside="JSON">
      <Textarea
        aria-label={slot.label}
        aria-invalid={problem !== null || undefined}
        spellCheck={false}
        value={isOwn ? typed! : written}
        placeholder={mixedLabel(value)}
        onChange={(event) => change(event.target.value)}
        className="block field-sizing-content max-h-60 min-h-14 resize-none rounded-sm px-2 py-1.5 mono-annotation font-normal"
      />
      {problem !== null && (
        <div className="flex items-start gap-2 pt-1 text-caption">
          <p role="alert" className="min-w-0 flex-1 text-danger">
            {problem}. The last value that worked is still in use.
          </p>
          <button
            type="button"
            onClick={() => {
              drafts.delete(slot.key);
              setTyped(null);
            }}
            className="shrink-0 rounded-sm text-ink-muted underline hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
          >
            Go back to it
          </button>
        </div>
      )}
    </Row>
  );
}

/** The parameters of an effect or a transition, each heading as a line over its own. */
export function ParamList({
  host,
  component,
}: {
  host: Host;
  component: Component;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {grouped(component.params).map(({ group, members }) => (
        <div key={group ?? ""} className="flex flex-col gap-1.5">
          {group !== null && (
            <p className="pt-1 text-caption text-ink-muted">{group}</p>
          )}
          {members.map((parameter) => (
            <ParamRow key={parameter.id} host={host} parameter={parameter} />
          ))}
        </div>
      ))}
      {component.params.length === 0 && (
        <p className="text-caption text-ink-muted">Nothing to set on it.</p>
      )}
      <Strays host={host} component={component} />
    </div>
  );
}

/** Values the document has that the component does not, as when it was changed since, with a way to be rid of them. */
export function Strays({
  host,
  component,
}: {
  host: Host;
  component: Component;
}) {
  const known = new Set(component.params.map(({ id }) => id));
  const strays = [
    ...new Set(host.parts.flatMap(({ params }) => Object.keys(params))),
  ].filter((id) => !known.has(id));
  if (strays.length === 0) {
    return null;
  }
  return (
    <p className="pt-1 text-caption text-ink-muted">
      {component.title} has no{" "}
      <span className="mono-annotation">{strays.join(", ")}</span>.{" "}
      <button
        type="button"
        onClick={() =>
          host.change(
            "Remove values that are not used",
            (params) =>
              Object.fromEntries(
                Object.entries(params).filter(([id]) => known.has(id)),
              ),
            null,
          )
        }
        className="rounded-sm underline hover:text-ink focus-visible:focus-ring focus-visible:outline-none"
      >
        Remove
      </button>
    </p>
  );
}
