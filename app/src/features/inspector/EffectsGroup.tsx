import { useEffect, useRef, useState, type PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import type { AppliedEffect, Component } from "@/connection/api";
import { applyEffect } from "@/features/editor/changes";
import { useClosed } from "@/features/inspector/closed";
import { FilterList } from "@/features/inspector/FilterList";
import { Group } from "@/features/inspector/Group";
import { ParamList } from "@/features/inspector/ParamRow";
import { ResetButton } from "@/features/inspector/Row";
import {
  changeClips,
  timeIn,
  type Host,
  type Picked,
  type Span,
} from "@/features/inspector/slots";
import { useComponents } from "@/features/library/components";
import { countLabel } from "@/lib/format";
import { moved, useReorder } from "@/lib/reorder";
import { cn } from "@/lib/utils";

export type Medium = Component["medium"];

/** Changes the effects of whatever they are on. */
type ChangeEffects = (
  label: string,
  make: (effects: AppliedEffect[]) => AppliedEffect[],
  key: string | null,
) => void;

/** The effects of a clip, in the order they apply; for several clips, a way to put one on all of them. */
export function ClipEffects({
  picked,
  on,
  standalone = false,
}: {
  picked: Picked;
  on: Medium[];
  /** Render as the primary contents of the Effects tab without an outer collapsible header. */
  standalone?: boolean;
}) {
  const ids = picked.map(({ id }) => id);
  const [{ clip }] = picked;
  return (
    <EffectsGroup
      effects={picked.length === 1 ? clip.effects : null}
      span={clip}
      on={on}
      standalone={standalone}
      onAdd={(component) => applyEffect(component, ids)}
      onChange={(label, make, key) =>
        changeClips(
          picked,
          label,
          (current) => ({ ...current, effects: make(current.effects) }),
          key,
        )
      }
    />
  );
}

export function EffectsGroup({
  effects,
  span,
  on,
  standalone = false,
  empty = "None yet. They apply in the order they are listed.",
  onAdd,
  onChange,
}: {
  /** Null for several clips, whose effects are not shown together. */
  effects: AppliedEffect[] | null;
  /** What their values are timed from the start of. */
  span: Span;
  /** What there is to change: a picture, a sound, or both. */
  on: Medium[];
  /** Render without a collapsible section wrapper, for a dedicated Effects tab. */
  standalone?: boolean;
  empty?: string;
  onAdd: (component: Component) => void;
  onChange: ChangeEffects;
}) {
  const { components } = useComponents();
  const list = useRef<HTMLUListElement>(null);
  const [, setClosed] = useClosed("Effects");
  const count = effects?.length ?? 0;
  const offCount = effects?.filter((each) => !each.enabled).length ?? 0;
  const before = useRef(count);
  // One that was just put on is what a person sets next.
  useEffect(() => {
    if (count > before.current) {
      list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
    }
    before.current = count;
  }, [count]);
  const { dragging, start, dragged } = useReorder(
    list,
    (id, index) =>
      onChange(
        "Reorder effects",
        (current) =>
          moved(
            current,
            current.findIndex((effect) => effect.id === id),
            index,
          ),
        "effects-order",
      ),
    "vertical",
  );

  if (standalone) {
    return (
      <div className="flex flex-col">
        <div className="flex h-9 items-center justify-between gap-2 border-b border-line pr-2 pl-3">
          <span className="truncate text-caption text-ink-muted">
            {effects === null
              ? "Add to selected clips"
              : count === 0
                ? "No effects"
                : offCount > 0
                  ? `${countLabel(count, "effect")} · ${offCount} off`
                  : countLabel(count, "effect")}
          </span>
          <AddEffect on={on} onAdd={onAdd} />
        </div>
        {effects === null ? (
          <div className="flex flex-col items-start gap-2 px-3 py-4">
            <p className="text-caption text-ink-muted">
              Effects on multiple clips are not shown together. Add one to apply
              it to all of them.
            </p>
            <AddEffect
              on={on}
              onAdd={onAdd}
              label="Add effect"
              variant="secondary"
            />
          </div>
        ) : effects.length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-3 py-4">
            <p className="text-caption text-ink-muted">
              Effects apply in the order they are listed.
            </p>
            <AddEffect
              on={on}
              onAdd={onAdd}
              label="Add effect"
              variant="secondary"
            />
          </div>
        ) : (
          <ul ref={list} className="flex flex-col border-b border-line">
            {effects.map((effect) => (
              <Effect
                key={effect.id}
                effect={effect}
                component={components.get(effect.component)}
                span={span}
                isDragging={dragging === effect.id}
                onGrip={(event) => start(effect.id, event)}
                wasDragged={dragged}
                onChange={onChange}
              />
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <Group
      name="Effects"
      badge={count > 0 ? count : undefined}
      aside={
        <AddEffect
          on={on}
          onAdd={(component) => {
            setClosed(false);
            onAdd(component);
          }}
        />
      }
    >
      {effects === null ? (
        <p className="text-caption text-ink-muted">
          Add one to put it on all of them.
        </p>
      ) : effects.length === 0 ? (
        <p className="text-caption text-ink-muted">{empty}</p>
      ) : (
        <ul ref={list} className="-my-1 -mr-1 -ml-3 flex flex-col">
          {effects.map((effect) => (
            <Effect
              key={effect.id}
              effect={effect}
              component={components.get(effect.component)}
              span={span}
              isDragging={dragging === effect.id}
              onGrip={(event) => start(effect.id, event)}
              wasDragged={dragged}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </Group>
  );
}

function Effect({
  effect,
  component,
  span,
  isDragging,
  onGrip,
  wasDragged,
  onChange,
}: {
  effect: AppliedEffect;
  component: Component | undefined;
  span: Span;
  isDragging: boolean;
  onGrip: (event: PointerEvent) => void;
  /** Whether a drag just ended here, whose click is not one. */
  wasDragged: () => boolean;
  onChange: ChangeEffects;
}) {
  const { id, enabled, params } = effect;
  const [isClosed, setClosed] = useClosed(`effect ${id}`);
  const title = component?.title ?? effect.component;
  const isOpen = !isClosed && !isDragging;
  const change = (
    label: string,
    make: (current: AppliedEffect) => AppliedEffect,
    key: string | null = null,
  ) =>
    onChange(
      label,
      (effects) => effects.map((each) => (each.id === id ? make(each) : each)),
      key,
    );
  const host: Host = {
    key: `effect:${id}`,
    parts: [{ params, span }],
    change: (label, make, key) =>
      change(
        label,
        (current) => ({
          ...current,
          params: make(current.params, timeIn(span)),
        }),
        key,
      ),
  };
  return (
    <li
      className={cn(
        "border-b border-line bg-panel last:border-b-0",
        isDragging && "relative z-10 border-y border-line-control bg-raised",
      )}
    >
      <div
        onPointerDown={(event) => {
          // The buttons in it are pressed, not dragged by.
          if (!(event.target as Element).closest("[data-still]")) {
            onGrip(event);
          }
        }}
        className={cn(
          "flex h-8 touch-none items-center gap-1 pr-1 pl-1.5 transition-colors",
          isOpen && "bg-field/40",
        )}
      >
        <Icon
          name="grip"
          className="size-3.5 cursor-grab text-ink-faint"
          label="Drag to reorder"
        />
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => !wasDragged() && setClosed(!isClosed)}
          className={cn(
            "flex h-full min-w-0 flex-1 cursor-default items-center gap-1 rounded-sm text-left text-label focus-visible:focus-ring focus-visible:outline-none",
            enabled ? "text-ink" : "text-ink-faint line-through",
          )}
        >
          <Icon
            name="chevron"
            className={cn(
              "size-3.5 shrink-0 text-ink-muted transition-transform",
              !isOpen && "-rotate-90",
            )}
          />
          <span className="truncate">{title}</span>
          {Object.keys(params).length > 0 && (
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full bg-accent-ink"
            />
          )}
        </button>
        <span data-still className="flex items-center gap-0.5">
          {Object.keys(params).length > 0 && (
            <ResetButton
              label={title}
              onClick={() =>
                change(`Reset ${title.toLowerCase()}`, (current) => ({
                  ...current,
                  params: {},
                }))
              }
            />
          )}
          <RowButton
            label={enabled ? "Turn off" : "Turn on"}
            icon={enabled ? "eye" : "eye-off"}
            active={!enabled}
            onClick={() =>
              change(
                `Turn ${title.toLowerCase()} ${enabled ? "off" : "on"}`,
                (current) => ({ ...current, enabled: !enabled }),
              )
            }
          />
          <RowButton
            label="Remove"
            icon="close"
            onClick={() =>
              onChange(
                `Remove ${title.toLowerCase()}`,
                (effects) => effects.filter((each) => each.id !== id),
                null,
              )
            }
          />
        </span>
      </div>
      {isOpen && (
        <div
          className={cn(
            "pt-1.5 pr-1 pb-2.5 pl-3 transition-opacity",
            !enabled && "opacity-60",
          )}
        >
          {component && component.problem === null ? (
            <ParamList host={host} component={component} />
          ) : (
            <p className="flex items-start gap-1.5 text-caption">
              <Icon name="warning" className="text-danger" />
              <span className="min-w-0 wrap-break-word">
                {component?.problem ??
                  `There is no component ${effect.component}. Put its folder back, or remove the effect.`}
              </span>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function RowButton({
  label,
  icon,
  active = false,
  onClick,
}: {
  label: string;
  icon: "eye" | "eye-off" | "close";
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active || undefined}
        onClick={onClick}
        className={cn(
          "grid size-5 cursor-default place-items-center rounded-sm hover:bg-hover hover:text-ink focus-visible:focus-ring focus-visible:outline-none",
          active ? "text-accent-ink" : "text-ink-muted",
        )}
      >
        <Icon name={icon} className="size-3.5" />
      </button>
    </Tooltip>
  );
}

function AddEffect({
  on,
  onAdd,
  label = "Add",
  variant = "ghost",
}: {
  on: Medium[];
  onAdd: (component: Component) => void;
  label?: string;
  variant?: "ghost" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  const { components } = useComponents();
  const effects = [...components.values()]
    .filter(
      ({ kind, medium, problem }) =>
        kind === "effect" && on.includes(medium) && problem === null,
    )
    .sort(
      (a, b) =>
        (a.category ?? "").localeCompare(b.category ?? "") ||
        a.title.localeCompare(b.title),
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content="Add an effect">
        <PopoverTrigger
          render={
            <Button
              size="sm"
              variant={variant}
              aria-label="Add an effect"
              className={cn(
                "gap-1",
                variant === "ghost" && "px-1.5 text-ink-muted hover:text-ink",
              )}
            />
          }
        >
          <Icon name="add" className="size-3.5" />
          {label}
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent label="Add an effect" className="w-60">
        <FilterList
          label="Find an effect"
          empty="No effect has that name."
          items={effects.map(({ ref, title, category, description }) => ({
            value: ref,
            label: title,
            group: category ?? "",
            words: description,
          }))}
          onPick={(ref) => {
            const component = components.get(ref);
            setOpen(false);
            if (component) {
              onAdd(component);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
