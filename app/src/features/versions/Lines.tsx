import { LANE, middle } from "@/features/versions/lanes";
import { cn } from "@/lib/utils";

/** How far down a row its node mark sits: centered on its first line of text. */
const MARK = 18;
const LINEAR_X = 14;

const laneColor = (lane: number) =>
  lane === 0 ? "bg-accent-ink/75" : "bg-line-control";

/** Dashed top-of-rail connector from the live Working Changes node down into the newest saved version. */
export function WorkingRail({ below }: { below: boolean }) {
  const size = 8;
  return (
    <>
      {below && (
        <span
          aria-hidden
          style={{ left: LINEAR_X, top: MARK }}
          className="absolute bottom-0 border-l border-dashed border-accent-ink/70"
        />
      )}
      <span
        aria-hidden
        style={{
          left: LINEAR_X - (size - 1) / 2,
          top: MARK - (size - 1) / 2,
          width: size,
          height: size,
        }}
        className="absolute bg-accent"
      />
    </>
  );
}

/** Single-column timeline rail for linear (current-fork) history. */
export function LinearRail({
  above,
  aboveDashed = false,
  below,
  kind,
  selected = false,
}: {
  above: boolean;
  aboveDashed?: boolean;
  below: boolean;
  kind: "head" | "version" | "automatic";
  selected?: boolean;
}) {
  const size = kind === "automatic" ? 5 : kind === "head" ? 8 : 7;
  return (
    <>
      {above && (
        <span
          aria-hidden
          style={{ left: LINEAR_X, height: MARK }}
          className={cn(
            "absolute top-0",
            aboveDashed
              ? "border-l border-dashed border-accent-ink/70"
              : "w-px bg-line-control",
          )}
        />
      )}
      {below && (
        <span
          aria-hidden
          style={{ left: LINEAR_X, top: MARK }}
          className="absolute bottom-0 w-px bg-line-control"
        />
      )}
      <span
        aria-hidden
        style={{
          left: LINEAR_X - (size - 1) / 2,
          top: MARK - (size - 1) / 2,
          width: size,
          height: size,
        }}
        className={cn(
          "absolute",
          kind === "head"
            ? "bg-accent-ink"
            : selected
              ? "border border-accent-ink bg-accent"
              : kind === "automatic"
                ? "bg-line-control"
                : "border border-line-control bg-panel",
        )}
      />
    </>
  );
}

/** Vertical continuation rail beside inline collapsed markers or branch callouts in linear mode. */
export function ContinuationRail({ dashed = false }: { dashed?: boolean }) {
  return (
    <span
      aria-hidden
      style={{ left: LINEAR_X }}
      className={cn(
        "absolute inset-y-0",
        dashed
          ? "border-l border-dashed border-accent-ink/70"
          : "w-px bg-line-control",
      )}
    />
  );
}

/** Lines that go by without a stop, beside something over a version such as its fork's name. */
export function PassingLines({
  lanes,
  dashedLane0 = false,
}: {
  lanes: number[];
  dashedLane0?: boolean;
}) {
  return (
    <>
      {dashedLane0 && (
        <span
          aria-hidden
          style={{ left: middle(0) }}
          className="absolute inset-y-0 border-l border-dashed border-accent-ink/70"
        />
      )}
      {lanes.map((lane) => (
        <span
          key={lane}
          aria-hidden
          style={{ left: middle(lane) }}
          className={cn(
            "absolute inset-y-0",
            lane === 0 ? "w-0.5 -translate-x-px" : "w-px",
            laneColor(lane),
          )}
        />
      ))}
    </>
  );
}

/** The lines beside one version in multi-fork graph mode, with its square node. */
export function VersionLines({
  lane,
  above,
  aboveDashed = false,
  below,
  passing = [],
  joining = [],
  mark,
  selected = false,
}: {
  lane: number;
  above: boolean;
  aboveDashed?: boolean;
  below: boolean;
  passing?: number[];
  joining?: number[];
  mark: "head" | "version" | "automatic";
  selected?: boolean;
}) {
  const size = mark === "automatic" ? 5 : 8;
  const widthClass = lane === 0 ? "w-0.5 -translate-x-px" : "w-px";
  return (
    <>
      <PassingLines lanes={passing} />
      {(above || aboveDashed) && (
        <span
          aria-hidden
          style={{ left: middle(lane), height: MARK }}
          className={cn(
            "absolute top-0",
            aboveDashed
              ? "border-l border-dashed border-accent-ink/70"
              : cn(widthClass, laneColor(lane)),
          )}
        />
      )}
      {below && (
        <span
          aria-hidden
          style={{ left: middle(lane), top: MARK }}
          className={cn("absolute bottom-0", widthClass, laneColor(lane))}
        />
      )}
      {joining.map((from) => (
        <span
          key={from}
          aria-hidden
          style={{
            left: middle(Math.min(lane, from)),
            width: Math.abs(from - lane) * LANE + 1,
            height: MARK,
          }}
          className={cn(
            "absolute top-0 border-b border-line-control",
            from > lane ? "border-r" : "border-l",
          )}
        />
      ))}
      <span
        aria-hidden
        style={{
          left: middle(lane) - (size - 1) / 2,
          top: MARK - (size - 1) / 2,
          width: size,
          height: size,
        }}
        className={cn(
          "absolute",
          mark === "head"
            ? "bg-accent-ink"
            : selected
              ? "border border-accent-ink bg-accent"
              : lane === 0 && mark !== "automatic"
                ? "border border-accent-ink bg-panel"
                : "bg-line-control",
        )}
      />
    </>
  );
}
