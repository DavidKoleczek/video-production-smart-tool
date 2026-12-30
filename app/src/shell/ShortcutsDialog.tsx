import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { COMMANDS, type Command } from "@/features/editor/commands";
import { overlay } from "@/features/editor/ui";
import { useHotkey } from "@/features/recording/hotkey";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";

const GROUPS: Command["group"][] = [
  "Playback",
  "Timeline",
  "Edit",
  "Tools",
  "Panes",
];

const POINTER = [
  { what: "Move clips without covering others", how: "Drag" },
  { what: "Move and make room", how: "Ctrl+Drag" },
  { what: "Copy", how: "Alt+Drag" },
  { what: "Trim", how: "Drag an edge" },
  { what: "Trim and close the gap", how: "Ctrl+Drag an edge" },
  { what: "Move the cut between two clips", how: "Drag where they meet" },
  { what: "Zoom at the pointer", how: "Ctrl+Wheel" },
  { what: "Scroll along the video", how: "Shift+Wheel" },
];

function Row({ what, keys }: { what: string; keys: string[] }) {
  return (
    <li className="flex min-h-6 items-center gap-3">
      <span className="min-w-0 flex-1 text-body">{what}</span>
      <span className="flex shrink-0 gap-1">
        {keys.map((each) => (
          <Kbd key={each}>{keysLabel(each)}</Kbd>
        ))}
      </span>
    </li>
  );
}

/** Every key and what a drag does with each held, from the same table that runs them. */
export function ShortcutsDialog() {
  const open = useStore(overlay) === "shortcuts";
  const hotkey = useHotkey();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && overlay.set(null)}>
      <DialogContent title="Keyboard shortcuts" className="max-w-220">
        <div className="min-h-0 columns-1 gap-8 overflow-y-auto px-5 py-4 sm:columns-2 lg:columns-3">
          {GROUPS.map((group) => (
            <section key={group} className="mb-4 break-inside-avoid">
              <h3 className="mb-1 text-label text-ink-muted">{group}</h3>
              <ul>
                {(Object.entries(COMMANDS) as [string, Command][])
                  .filter(([, command]) => command.group === group)
                  .map(([name, { label, keys }]) => (
                    <Row key={name} what={label} keys={keys.slice(0, 2)} />
                  ))}
                {group === "Tools" && hotkey && (
                  <Row what="Record, or stop" keys={[hotkey]} />
                )}
              </ul>
            </section>
          ))}
          <section className="mb-4 break-inside-avoid">
            <h3 className="mb-1 text-label text-ink-muted">Pointer</h3>
            <ul>
              {POINTER.map(({ what, how }) => (
                <Row key={what} what={what} keys={[how]} />
              ))}
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
