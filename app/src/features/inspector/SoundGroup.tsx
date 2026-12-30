import { NumberRow, SwitchRow } from "@/features/inspector/fields";
import { Group } from "@/features/inspector/Group";
import {
  isChanged,
  soundSlot,
  useSlot,
  type Picked,
} from "@/features/inspector/slots";
import { formatSigned } from "@/features/inspector/summary";
import { rounded } from "@/features/inspector/values";
import { cn } from "@/lib/utils";

export const QUIETEST_DB = -60;
export const LOUDEST_DB = 24;
const LONGEST_FADE = 3;

/** Where a sound is between the two sides, such as 30 L. */
const panLabel = (value: number) =>
  value === 0 ? "Center" : `${Math.abs(value)} ${value < 0 ? "L" : "R"}`;

function parsePan(text: string): number | null {
  const typed = text.trim().toLowerCase();
  if (typed === "" || typed === "c" || typed === "center") {
    return typed === "" ? null : 0;
  }
  const match = /^(-?\d+(?:\.\d+)?)\s*([lr]?)/.exec(typed);
  return match ? Number(match[1]) * (match[2] === "l" ? -1 : 1) : null;
}

/** How a clip's sound is played. */
export function SoundGroup({ picked }: { picked: Picked }) {
  const gain = soundSlot(picked, "gain_db", "Gain");
  const pan = soundSlot(picked, "pan", "Pan");
  const fadeIn = soundSlot(picked, "fade_in", "Fade in");
  const fadeOut = soundSlot(picked, "fade_out", "Fade out");
  const muted = soundSlot(picked, "muted", "Mute");
  const gainState = useSlot(gain);
  const mutedState = useSlot(muted);
  const isMuted = mutedState.value === true;
  const shortest = Math.min(...picked.map(({ clip }) => clip.duration));
  const fade = {
    min: 0,
    max: rounded(shortest, 2),
    softMax: rounded(Math.min(shortest, LONGEST_FADE), 2),
    step: 0.05,
    unit: "s",
  };
  const summaryParts: string[] = [];
  if (isMuted) {
    summaryParts.push("Muted");
  }
  if (isChanged(gain) && typeof gainState.value === "number") {
    summaryParts.push(`${formatSigned(rounded(gainState.value, 1))} dB`);
  }
  return (
    <Group
      name="Sound"
      badge={isMuted ? "Muted" : undefined}
      summary={summaryParts.length > 0 ? summaryParts.join(" · ") : undefined}
      slots={[gain, pan, fadeIn, fadeOut, muted]}
    >
      <div
        className={cn(
          "flex flex-col gap-1.5 transition-opacity",
          isMuted && "opacity-60",
        )}
      >
        <NumberRow
          slot={gain}
          keyed
          min={QUIETEST_DB}
          max={LOUDEST_DB}
          softMin={-40}
          softMax={12}
          origin={0}
          step={0.5}
          format={formatSigned}
          unit="dB"
        />
        <NumberRow
          slot={pan}
          keyed
          factor={100}
          min={-100}
          max={100}
          origin={0}
          format={panLabel}
          parse={parsePan}
        />
        <NumberRow slot={fadeIn} {...fade} />
        <NumberRow slot={fadeOut} {...fade} />
      </div>
      <SwitchRow slot={muted} />
    </Group>
  );
}
