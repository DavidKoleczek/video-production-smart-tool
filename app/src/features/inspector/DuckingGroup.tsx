import { ValueField } from "@/components/ui/value-field";
import type { Ducking, Track } from "@/connection/api";
import { SwitchLine } from "@/features/inspector/fields";
import { Group } from "@/features/inspector/Group";
import { ResetButton } from "@/features/inspector/Row";
import { QUIETEST_DB } from "@/features/inspector/SoundGroup";
import { formatSigned } from "@/features/inspector/summary";
import { FIELD } from "@/features/inspector/values";
import { countLabel } from "@/lib/format";
import { trackName, trackTag } from "@/timeline/labels";

const USUAL: Ducking = { under: [], gain_db: -12, attack: 0.2, release: 0.6 };

const FIELD_RESET_GRID =
  "grid grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-1";

const SECONDS = {
  min: 0,
  max: 10,
  softMax: 3,
  step: 0.05,
  precision: 2,
  unit: "s",
  className: FIELD,
};

function duckingBadge(
  duck: Ducking | null,
  tracks: Track[],
): string | undefined {
  if (!duck || duck.under.length === 0) {
    return undefined;
  }
  if (duck.under.length === 1) {
    const target = tracks.find((each) => each.id === duck.under[0]);
    return target ? `Under ${trackTag(target, tracks)}` : "On";
  }
  return countLabel(duck.under.length, "track");
}

/** Has a track step down while others play, as music does under a voice. */
export function DuckingGroup({
  track,
  tracks,
  onChange,
}: {
  track: Track;
  tracks: Track[];
  onChange: (label: string, duck: Ducking | null, key: string | null) => void;
}) {
  const { duck } = track;
  const others = tracks.filter(({ id }) => id !== track.id);
  const now = duck ?? USUAL;
  const set = (next: Partial<Ducking>, key: string | null) =>
    onChange("Change ducking", { ...now, ...next }, key);
  const toggle = (id: string, on: boolean) => {
    const rest = now.under.filter((each) => each !== id);
    const under = on ? [...rest, id] : rest;
    onChange(
      on ? "Duck under a track" : "Stop ducking under a track",
      under.length > 0 ? { ...now, under } : null,
      null,
    );
  };
  return (
    <Group
      name="Ducking"
      defaultOpen={duck !== null}
      badge={duckingBadge(duck, tracks)}
      changed={duck !== null}
      onReset={duck ? () => onChange("Stop ducking", null, null) : undefined}
    >
      <p className="text-caption text-ink-muted">
        {others.length > 0
          ? "Steps down while these play."
          : "Steps down while other tracks play, once there are any."}
      </p>
      {others.length > 0 && (
        <div className="flex flex-col gap-0.5">
          {others.map((other) => (
            <SwitchLine
              key={other.id}
              tag={trackTag(other, tracks)}
              label={trackName(other, tracks)}
              checked={now.under.includes(other.id)}
              onChange={(on) => toggle(other.id, on)}
            />
          ))}
        </div>
      )}
      {duck && (
        <div className="flex flex-col gap-1.5 pt-1">
          <div className={FIELD_RESET_GRID}>
            <ValueField
              label="Down by"
              value={duck.gain_db}
              min={QUIETEST_DB}
              max={0}
              softMin={-40}
              step={0.5}
              precision={1}
              format={formatSigned}
              unit="dB"
              onReset={
                duck.gain_db !== USUAL.gain_db
                  ? () => set({ gain_db: USUAL.gain_db }, null)
                  : undefined
              }
              onChange={(gain_db) => set({ gain_db }, "duck-gain")}
              className={FIELD}
            />
            {duck.gain_db !== USUAL.gain_db ? (
              <ResetButton
                label="Down by"
                onClick={() => set({ gain_db: USUAL.gain_db }, null)}
              />
            ) : (
              <span />
            )}
          </div>
          <div className={FIELD_RESET_GRID}>
            <ValueField
              {...SECONDS}
              label="Goes down in"
              value={duck.attack}
              onReset={
                duck.attack !== USUAL.attack
                  ? () => set({ attack: USUAL.attack }, null)
                  : undefined
              }
              onChange={(attack) => set({ attack }, "duck-attack")}
            />
            {duck.attack !== USUAL.attack ? (
              <ResetButton
                label="Goes down in"
                onClick={() => set({ attack: USUAL.attack }, null)}
              />
            ) : (
              <span />
            )}
          </div>
          <div className={FIELD_RESET_GRID}>
            <ValueField
              {...SECONDS}
              label="Comes back in"
              value={duck.release}
              onReset={
                duck.release !== USUAL.release
                  ? () => set({ release: USUAL.release }, null)
                  : undefined
              }
              onChange={(release) => set({ release }, "duck-release")}
            />
            {duck.release !== USUAL.release ? (
              <ResetButton
                label="Comes back in"
                onClick={() => set({ release: USUAL.release }, null)}
              />
            ) : (
              <span />
            )}
          </div>
        </div>
      )}
    </Group>
  );
}
