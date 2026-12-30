import {
  Fragment,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Icon } from "@/components/ui/icon";
import { GROUP_LABEL } from "@/components/ui/popup";
import { cn } from "@/lib/utils";

export type FilterItem = {
  value: string;
  label: string;
  /** Those with the same one are together under it; under nothing when empty. */
  group: string;
  icon?: ReactNode;
  /** Words it is found by beside its label. */
  words?: string;
};

/** A list to pick one from, narrowed by typing, with the arrows moving in it while the cursor stays in the field. */
export function FilterList({
  label,
  empty,
  items,
  current,
  onPick,
}: {
  label: string;
  /** What to say when nothing is left. */
  empty: string;
  items: FilterItem[];
  /** The one picked now, which has a check. */
  current?: string;
  onPick: (value: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const sought = typed.trim().toLowerCase();
  const found = items.filter(({ label: name, words = "", group }) =>
    `${name} ${words} ${group}`.toLowerCase().includes(sought),
  );
  const active = Math.min(at, found.length - 1);

  const go = (next: number) => {
    const index = (next + found.length) % found.length;
    setAt(index);
    list.current
      ?.querySelector(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (found.length === 0) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      go(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      onPick(found[active].value);
    }
  };

  return (
    <div className="flex flex-col">
      <label className="mb-1 flex h-7 items-center gap-1.5 rounded-sm border border-line-control bg-field px-1.5 focus-within:border-ink">
        <Icon name="search" className="text-ink-muted" />
        <input
          autoFocus
          role="combobox"
          aria-label={label}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={
            found.length > 0 ? `${id}-${active}` : undefined
          }
          placeholder={label}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-label outline-none placeholder:text-ink-muted"
        />
      </label>
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        className="max-h-72 overflow-y-auto"
      >
        {found.map((item, index) => (
          <Fragment key={item.value}>
            {item.group !== "" && item.group !== found[index - 1]?.group && (
              <p className={GROUP_LABEL}>{item.group}</p>
            )}
            <div
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              data-index={index}
              onPointerMove={() => setAt(index)}
              // Before the field loses the focus, which would close what this is in.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onPick(item.value)}
              className={cn(
                "flex h-7 cursor-default items-center gap-2 rounded-sm px-2 text-label",
                index === active && "bg-hover",
              )}
            >
              {item.icon}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.value === current && (
                <Icon name="check" className="text-accent-ink" />
              )}
            </div>
          </Fragment>
        ))}
        {found.length === 0 && (
          <p className="px-2 py-1.5 text-caption text-ink-muted">{empty}</p>
        )}
      </div>
    </div>
  );
}
