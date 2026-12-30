import { useEffect, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { hotkey, refreshHotkey } from "@/features/recording/hotkey";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { poll } from "@/lib/poll";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const PROBLEMS = {
  taken: "Another program uses these keys.",
  "not-a-hotkey":
    "Use a function key other than F12, or two of Ctrl, Alt, and Shift with a letter or a number.",
};
// The keys are let go of for 2 seconds each time it is asked, so asking more often holds them.
const HOLD_MS = 500;
const MODIFIER_KEYS = ["Control", "Alt", "Shift", "Meta", "AltGraph"];

function modifiers({ ctrlKey, altKey, shiftKey }: KeyboardEvent): string[] {
  return [
    ...(ctrlKey ? ["Ctrl"] : []),
    ...(altKey ? ["Alt"] : []),
    ...(shiftKey ? ["Shift"] : []),
  ];
}

/** The key as the server names it. Letters and numbers are what they are with no modifiers, which `key` is not. */
function keyName({ key, nativeEvent }: KeyboardEvent): string {
  const letter = /^(?:Key|Digit)(.)$/.exec(nativeEvent.code)?.[1];
  if (letter === undefined) {
    return key === " " ? "Space" : key;
  }
  return /^[a-z0-9]$/i.test(key) ? key.toUpperCase() : letter;
}

/** Sets the keys that record and stop while the app runs, whatever program is in front, by pressing them. */
export function HotkeyField() {
  const keys = useSettings().settings.record_hotkey;
  const state = useStore(hotkey);
  const [typing, setTyping] = useState(false);
  const [held, setHeld] = useState<string[]>([]);

  useEffect(
    () => poll(() => refreshHotkey(typing), typing ? HOLD_MS : undefined),
    [typing],
  );

  if (!state?.is_supported) {
    return null;
  }

  const stop = () => {
    setTyping(false);
    setHeld([]);
  };
  const keep = (record_hotkey: string | null) => {
    updateSettings((current) => ({ ...current, record_hotkey }));
    stop();
  };
  const press = (event: KeyboardEvent) => {
    if (!typing || event.key === "Tab") {
      return;
    }
    // Every key is for the field: Escape does not close the settings, nor F5 load the app again.
    event.preventDefault();
    event.stopPropagation();
    if (MODIFIER_KEYS.includes(event.key)) {
      setHeld(modifiers(event));
    } else if (event.key === "Escape") {
      stop();
    } else {
      keep([...modifiers(event), keyName(event)].join("+"));
    }
  };
  const shown = typing
    ? held.length > 0
      ? `${held.join("+")}+`
      : "Press keys"
    : (keys ?? "None");

  return (
    <div className="px-2 pb-2.5">
      <p className="mb-1.5 text-label text-ink-muted">Recording hotkey</p>
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="sm"
          aria-label={`Recording hotkey: ${shown}`}
          aria-pressed={typing}
          onClick={() => setTyping(true)}
          onBlur={stop}
          onKeyDown={press}
          onKeyUp={(event) => typing && setHeld(modifiers(event))}
          className={cn(
            "min-w-0 flex-1 mono-value",
            typing
              ? "border-accent-ink bg-accent-soft hover:bg-accent-soft"
              : keys === null && "text-ink-muted",
          )}
        >
          {shown}
        </Button>
        {keys !== null && (
          <Button
            size="sm"
            icon
            aria-label="Remove the hotkey"
            onClick={() => keep(null)}
          >
            <Icon name="close" />
          </Button>
        )}
      </div>
      {state.problem && !typing && (
        <p role="alert" className="mt-1 text-caption text-danger">
          {PROBLEMS[state.problem]}
        </p>
      )}
    </div>
  );
}
