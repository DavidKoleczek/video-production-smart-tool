import { useRef, useState } from "react";

import { Icon } from "@/components/ui/icon";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import type { Fork } from "@/connection/api";
import { workOn } from "@/features/versions/acting";
import { renameFork } from "@/features/versions/versions";
import { cn } from "@/lib/utils";

/** A fork's name over its newest version in multi-fork view, with a menu to switch to it or rename it. */
export function ForkTag({ fork, current }: { fork: Fork; current: boolean }) {
  const [typed, setTyped] = useState<string | null>(null);
  const renaming = useRef(false);

  if (typed !== null) {
    const commit = () => {
      const name = typed.trim();
      if (name && name !== fork.name) {
        void renameFork(fork.id, name);
      }
      setTyped(null);
    };
    return (
      <input
        autoFocus
        aria-label="Fork name"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            commit();
          } else if (event.key === "Escape") {
            setTyped(null);
          }
        }}
        className="h-5 w-40 min-w-0 rounded-sm border border-ink bg-panel px-1.5 text-label text-ink outline-none"
      />
    );
  }
  return (
    <Menu
      onOpenChangeComplete={(open) => {
        // Not before, since the menu gives focus back to its trigger as it closes.
        if (!open && renaming.current) {
          renaming.current = false;
          setTyped(fork.name);
        }
      }}
    >
      <MenuTrigger
        className={cn(
          "inline-flex h-5 max-w-full min-w-0 cursor-default items-center gap-1 rounded-sm border px-1.5 text-label focus-visible:focus-ring focus-visible:outline-none",
          current
            ? "border-accent-ink bg-accent-soft text-ink"
            : "border-line-control text-ink-muted hover:bg-hover hover:text-ink",
        )}
      >
        <Icon name="fork" />
        <span className="truncate">{fork.name}</span>
      </MenuTrigger>
      <MenuContent>
        <MenuItem disabled={current} onClick={() => void workOn(fork)}>
          {current ? "Active fork" : `Switch to ${fork.name}`}
        </MenuItem>
        <MenuItem
          onClick={() => {
            renaming.current = true;
          }}
        >
          Rename
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
