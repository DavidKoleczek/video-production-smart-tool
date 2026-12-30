import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAssets } from "@/features/assets/assets";
import { PlanCompareBar } from "@/features/versions/CompareBar";
import { forkNameOf } from "@/features/versions/graph";
import {
  planPlace,
  planReview,
  review,
  type PlanSide,
} from "@/features/versions/reviewing";
import { useVersions } from "@/features/versions/versions";
import { givenLabel, shortVersion } from "@/features/versions/words";
import { useSize } from "@/lib/canvas";
import { baseName } from "@/lib/paths";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  aligned,
  isSame,
  movedWords,
  otherSide,
  sectionName,
  type ComparedSection,
  type SectionField,
  type Side,
} from "./compare";
import { Changed, ComparedMarkdown, ComparedText } from "./ComparedText";
import { computeTimings, formatClock } from "./plan";
import { openAssetInViewer, setWorkspaceMode } from "./store";
import type { PlanSection, SectionTiming } from "./types";

const SIDES: Side[] = ["before", "after"];
// Less than this leaves two plans too narrow to read.
const TWO_SIDES_LEAST = 640;
// The bar with the names of the two, which stays over what scrolls.
const NAMES_HEIGHT = 40;

type Plans = NonNullable<ReturnType<typeof planReview.get>>;

/**
 * Two plans beside each other, a row for each section, with what differs set off. Where there is no room for both, the
 * one that is switched to.
 */
export function PlanComparison({
  hidden,
  onScrolled,
}: {
  hidden: boolean;
  /** Told of the sections to go on from: the one gone to last while it is in view, then from the topmost one on. */
  onScrolled: (sections: string[]) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const { comparing } = useVersions();
  const plans = useStore(planReview);
  const isNarrow = width > 0 && width < TWO_SIDES_LEAST;
  const shown =
    !isNarrow || !plans
      ? null
      : comparing?.showing === "version"
        ? plans.versionSide
        : otherSide(plans.versionSide);
  return (
    <div
      ref={root}
      hidden={hidden}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <PlanCompareBar hasSwitch={isNarrow} />
      {plans &&
        (plans.changes.length > 0 ? (
          <Rows
            key={`${plans.before.version?.id}/${plans.after.version?.id}`}
            plans={plans}
            shown={shown}
            onScrolled={onScrolled}
          />
        ) : (
          <Alike isWithCurrent={!comparing?.since} />
        ))}
    </div>
  );
}

function Alike({ isWithCurrent }: { isWithCurrent: boolean }) {
  const isRecut = useStore(review, ({ changes }) => changes.length > 0);
  return (
    <EmptyState
      tile={<Icon name="details" size={24} />}
      tileClassName="bg-pastel-lilac"
      title="Same plan"
      className="flex-1"
      action={
        isWithCurrent &&
        isRecut && (
          <Button
            variant="secondary"
            onClick={() => setWorkspaceMode("timeline")}
          >
            Compare timelines
          </Button>
        )
      }
    />
  );
}

function Rows({
  plans,
  shown,
  onScrolled,
}: {
  plans: Plans;
  /** The only side there is room for; null when there is for both. */
  shown: Side | null;
  onScrolled: (sections: string[]) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const top = useRef<{ id: string; offset: number } | null>(null);
  const place = useStore(planPlace);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const timings = {
    before: computeTimings(plans.before.plan),
    after: computeTimings(plans.after.plan),
  };

  const topOf = () =>
    viewport.current!.getBoundingClientRect().top + NAMES_HEIGHT;

  const noteTop = () => {
    const line = topOf();
    const { bottom } = viewport.current!.getBoundingClientRect();
    const onward = plans.sections.flatMap(({ id }) => {
      const box = rows.current.get(id)?.getBoundingClientRect();
      return box && box.bottom > line
        ? [{ id, offset: box.top - line, isSeen: box.top < bottom }]
        : [];
    });
    top.current = onward[0] ?? null;
    const last = onward.filter(({ id, isSeen }) => isSeen && id === place?.id);
    onScrolled([...last, ...onward].map(({ id }) => id));
  };

  // The other side is of another height, so the section that was looked at would be elsewhere.
  useLayoutEffect(() => {
    const row = top.current && rows.current.get(top.current.id);
    if (row) {
      const box = row.getBoundingClientRect();
      // When it is shorter on this side, some of it still shows.
      const most = Math.min(0, NAMES_HEIGHT - box.height);
      const offset = Math.max(top.current!.offset, most);
      viewport.current!.scrollTop += box.top - topOf() - offset;
    }
  }, [shown]);

  const goTo = useEffectEvent((id: string) => {
    rows.current
      .get(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    onScrolled([id]);
  });
  useEffect(() => {
    if (place) {
      goTo(place.id);
    }
  }, [place]);

  const toggle = (id: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });

  const columns = shown ? "grid-cols-1" : "grid-cols-2";
  return (
    <ScrollArea
      className="flex-1"
      contentClassName="px-4 pb-12"
      viewportRef={viewport}
      onScroll={noteTop}
    >
      <div
        className={cn("sticky top-0 z-10 grid gap-x-4 bg-canvas", columns)}
        style={{ height: NAMES_HEIGHT }}
      >
        {SIDES.map((side) => (
          <Name
            key={side}
            side={plans[side]}
            seconds={timings[side].totalDuration}
            hidden={shown === otherSide(side)}
          />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {plans.sections.map((section) => {
          const isFoldable =
            section.fields.length === 0 &&
            section.before !== null &&
            section.after !== null;
          return (
            <SectionRow
              key={section.id}
              ref={(node) => {
                if (node) {
                  rows.current.set(section.id, node);
                } else {
                  rows.current.delete(section.id);
                }
              }}
              section={section}
              plans={plans}
              shown={shown}
              timings={{
                before: timings.before.bySection.get(section.id),
                after: timings.after.bySection.get(section.id),
              }}
              isAt={place?.id === section.id}
              isOpen={!isFoldable || opened.has(section.id)}
              onToggle={isFoldable ? () => toggle(section.id) : null}
              columns={columns}
            />
          );
        })}
      </div>
    </ScrollArea>
  );
}

/** Which plan a column has, and how long it is estimated to be. */
function Name({
  side: { version },
  seconds,
  hidden,
}: {
  side: PlanSide;
  seconds: number;
  hidden: boolean;
}) {
  const { history } = useVersions();
  const fork =
    version && version.fork !== history.current
      ? forkNameOf(history, version)
      : null;
  return (
    <h2
      hidden={hidden}
      className="flex min-w-0 items-center gap-2 px-1 text-label text-ink"
    >
      {version ? (
        <>
          <span className="shrink-0 mono-value text-accent-ink">
            {shortVersion(version)}
          </span>
          <span className="truncate">{givenLabel(version)}</span>
          {fork && <span className="truncate text-ink-muted">{fork}</span>}
        </>
      ) : (
        "Current"
      )}
      <span className="ml-auto shrink-0 mono-annotation text-ink-muted">
        {formatClock(seconds)}
      </span>
    </h2>
  );
}

type Timings = Record<Side, SectionTiming | undefined>;

function SectionRow({
  section,
  plans,
  shown,
  timings,
  isAt,
  isOpen,
  onToggle,
  columns,
  ref,
}: {
  section: ComparedSection;
  plans: Plans;
  shown: Side | null;
  timings: Timings;
  /** Whether it is the one gone to last. */
  isAt: boolean;
  isOpen: boolean;
  /** Folds and unfolds it; null for one that differs, which is never folded. */
  onToggle: (() => void) | null;
  columns: string;
  ref: Ref<HTMLDivElement>;
}) {
  const border = isAt ? "border-line-control" : "border-line";
  if (!isOpen && onToggle) {
    return (
      <div ref={ref} style={{ scrollMarginTop: NAMES_HEIGHT }}>
        <button
          type="button"
          aria-expanded={false}
          onClick={onToggle}
          className={cn(
            "grid w-full cursor-default gap-x-4 rounded-md text-left focus-visible:focus-ring focus-visible:outline-none",
            columns,
          )}
        >
          {SIDES.map((side) => (
            <span
              key={side}
              hidden={shown === otherSide(side)}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded-md border bg-panel/50 px-3 py-1.5 text-ink-muted transition-colors hover:text-ink",
                border,
              )}
            >
              <Icon name="chevron" className="-rotate-90" />
              <Heading section={section} side={side} />
              <span className="shrink-0 mono-annotation">
                {lengthOf(timings[side])}
              </span>
            </span>
          ))}
        </button>
      </div>
    );
  }

  const slots = slotsOf(section, plans, timings);
  return (
    <div
      ref={ref}
      style={{ scrollMarginTop: NAMES_HEIGHT }}
      className={cn("grid gap-x-4", columns)}
    >
      {SIDES.map((side, column) => {
        const place = {
          gridColumn: shown ? 1 : column + 1,
          gridRow: `1 / span ${slots.length + 1}`,
        };
        const isHidden = shown === otherSide(side);
        if (!section[side]) {
          return (
            <div
              key={side}
              hidden={isHidden}
              style={place}
              className={cn(
                "rounded-lg border border-dashed bg-[repeating-linear-gradient(135deg,var(--line)_0_1px,transparent_1px_8px)]",
                border,
              )}
            >
              {/* Beside the section itself this would say the same again. */}
              {shown && (
                <span className="m-1.5 flex items-center gap-2 rounded-sm bg-canvas px-2 py-1 text-ink-muted">
                  <Heading section={section} side={otherSide(side)} />
                </span>
              )}
            </div>
          );
        }
        const isAlone = section[otherSide(side)] === null;
        return (
          <article
            key={side}
            hidden={isHidden}
            style={place}
            className={cn(
              "relative grid grid-rows-subgrid overflow-hidden rounded-lg border bg-panel",
              border,
              isAlone && edgeOf(side),
            )}
          >
            <header className="flex min-w-0 items-center gap-2 px-4 pt-3 pb-1">
              {onToggle && (
                <Button
                  size="sm"
                  icon
                  aria-label="Collapse section"
                  onClick={onToggle}
                  className="-ml-2"
                >
                  <Icon name="chevron" />
                </Button>
              )}
              <Heading section={section} side={side} isLarge />
            </header>
            {slots.map(({ key, isChanged, [side]: cell }) => (
              <div
                key={key}
                className={cn(
                  "relative min-w-0 px-4 py-1.5 last:pb-4",
                  isChanged && cell && edgeOf(side),
                )}
              >
                {cell}
              </div>
            ))}
          </article>
        );
      })}
    </div>
  );
}

/** A line down the left of what only this side has. */
const edgeOf = (side: Side) =>
  cn(
    "before:absolute before:inset-y-0 before:left-0 before:w-0.75",
    side === "before" ? "before:bg-danger" : "before:bg-accent-ink",
  );

function Heading({
  section,
  side,
  isLarge = false,
}: {
  section: ComparedSection;
  side: Side;
  isLarge?: boolean;
}) {
  const { before, after, from, to, change, isMoved, fields } = section;
  const [own, other, index] =
    side === "before" ? [before, after, from] : [after, before, to];
  if (!own || index === null) {
    return null;
  }
  return (
    <>
      <span className="shrink-0 mono-annotation text-ink-faint">
        {String(index + 1).padStart(2, "0")}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1",
          isLarge ? "text-title text-ink" : "truncate text-body font-medium",
        )}
      >
        {other && fields.includes("title") ? (
          <ComparedText side={side} text={own.title} other={other.title} />
        ) : (
          sectionName(own, index)
        )}
      </span>
      {change === "added" && (
        <Tag className="border-accent-ink/35 bg-accent-soft text-accent-ink">
          Added
        </Tag>
      )}
      {change === "removed" && (
        <Tag className="border-danger/35 bg-danger-soft text-danger">
          Removed
        </Tag>
      )}
      {isMoved && side === "after" && (
        <Tag className="border-line-control bg-field text-ink">
          <span className="block first-letter:uppercase">
            {movedWords(section)}
          </span>
        </Tag>
      )}
    </>
  );
}

function Tag({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-sm border px-1.5 py-0.5 text-caption",
        className,
      )}
    >
      {children}
    </span>
  );
}

const lengthOf = (timing: SectionTiming | undefined): string | null =>
  timing?.duration === null || timing?.duration === undefined
    ? null
    : timing.source === "narration"
      ? `~${formatClock(timing.duration)}`
      : formatClock(timing.duration);

/** One thing of a section, at the same height on both sides; null on a side that does not have it. */
type Slot = Record<Side, ReactNode> & { key: string; isChanged: boolean };

/** What either side has under the heading of a section, in the order its card has it. */
function slotsOf(
  section: ComparedSection,
  plans: Plans,
  timings: Timings,
): Slot[] {
  const { before, after, fields } = section;
  const isIn = (field: SectionField) => fields.includes(field);
  const slots: Slot[] = [];

  const add = (
    key: string,
    isChanged: boolean,
    draw: (side: Side) => ReactNode,
  ) => {
    const slot = {
      key,
      isChanged,
      before: before && draw("before"),
      after: after && draw("after"),
    };
    if (slot.before || slot.after) {
      slots.push(slot);
    }
  };
  /** The text `read` gives of each side, for one that has any. */
  const textOf = (side: Side, read: (section: PlanSection) => string) => {
    const other = section[otherSide(side)];
    return {
      side,
      text: read(section[side]!),
      other: other && read(other),
    };
  };

  add("duration", isIn("duration"), (side) => {
    const length = lengthOf(timings[side]);
    return (
      length && (
        <p className="flex items-center gap-2 text-caption text-ink-muted">
          Estimated length
          <span className="mono-annotation text-ink">
            {isIn("duration") ? (
              <Changed side={side}>{length}</Changed>
            ) : (
              length
            )}
          </span>
        </p>
      )
    );
  });

  add("summary", isIn("summary"), (side) => {
    const summary = textOf(side, (each) => each.summary);
    return (
      summary.text && (
        <p className="text-[14px]/5.5 whitespace-pre-wrap text-ink-muted">
          <ComparedText {...summary} />
        </p>
      )
    );
  });

  // The cards do not show which scene of the timeline a section is, so it is only told when it is another.
  if (isIn("markerId")) {
    add("markerId", true, (side) => {
      const { document } = plans[side];
      const id = section[side]!.markerId;
      return (
        id && (
          <Labelled label="Scene">
            <Changed side={side}>
              {document.sequences[document.main]?.markers[id]?.label || id}
            </Changed>
          </Labelled>
        )
      );
    });
  }

  const addTransition = (
    field: "transitionIn" | "transitionOut",
    label: string,
  ) =>
    add(field, isIn(field), (side) => {
      const transition = textOf(side, (each) => each[field]);
      return (
        transition.text && (
          <Labelled label={label}>
            <ComparedText {...transition} />
          </Labelled>
        )
      );
    });
  addTransition("transitionIn", "Transition in");

  const cues = aligned(before?.onScreenText ?? [], after?.onScreenText ?? []);
  cues.forEach((cue, index) =>
    add(
      `text/${cue.id}`,
      isIn("onScreenText") && (cue.isMoved || !isSame(cue.before, cue.after)),
      (side) => {
        const own = cue[side];
        const other = section[otherSide(side)] && cue[otherSide(side)];
        const isWhole = section[otherSide(side)] === null;
        return (
          (own || (index === 0 && section[side]!.onScreenText.length > 0)) && (
            <Labelled label={index === 0 ? "On-screen text" : null}>
              {own && (
                <span className="flex gap-3">
                  <span className="mono-value/5.5 w-10 shrink-0 text-ink-muted">
                    {isWhole || own.at === other?.at ? (
                      own.at
                    ) : (
                      <Changed side={side}>{own.at}</Changed>
                    )}
                  </span>
                  <span className="min-w-0 whitespace-pre-wrap">
                    <ComparedText
                      side={side}
                      text={own.text}
                      other={isWhole ? null : (other?.text ?? "")}
                    />
                  </span>
                </span>
              )}
            </Labelled>
          )
        );
      },
    ),
  );

  const assets = aligned(before?.assets ?? [], after?.assets ?? []);
  assets.forEach((entry, index) =>
    add(
      `asset/${entry.id}`,
      isIn("assets") && (entry.isMoved || !isSame(entry.before, entry.after)),
      (side) => {
        const own = entry[side];
        const isWhole = section[otherSide(side)] === null;
        const other = entry[otherSide(side)];
        return (
          (own || (index === 0 && section[side]!.assets.length > 0)) && (
            <Labelled label={index === 0 ? "Assets" : null}>
              {own && (
                <span className="flex flex-col items-start gap-1 rounded-md border border-line/70 bg-field/40 px-3 py-2">
                  {own.asset && (
                    <AssetFile
                      path={own.asset}
                      changedOn={
                        isWhole || own.asset === other?.asset ? null : side
                      }
                    />
                  )}
                  {own.description && (
                    <span className="whitespace-pre-wrap">
                      <ComparedText
                        side={side}
                        text={own.description}
                        other={isWhole ? null : (other?.description ?? "")}
                      />
                    </span>
                  )}
                </span>
              )}
            </Labelled>
          )
        );
      },
    ),
  );

  add("narration", isIn("narration"), (side) => {
    const narration = textOf(side, (each) => each.narration);
    return (
      narration.text && (
        <Labelled label="Narration / Voice">
          <ComparedMarkdown {...narration} kind="narration" />
        </Labelled>
      )
    );
  });

  add("bullets", isIn("bullets"), (side) => {
    const bullets = textOf(side, (each) => each.bullets);
    return (
      bullets.text && (
        <Labelled label="Section details">
          <ComparedMarkdown {...bullets} kind="bullets" />
        </Labelled>
      )
    );
  });

  addTransition("transitionOut", "Transition out");
  return slots;
}

function Labelled({
  label,
  children,
}: {
  label: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-[14px]/5.5 text-ink">
      {label && <span className="text-label text-ink-muted">{label}</span>}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function AssetFile({
  path,
  changedOn,
}: {
  path: string;
  /** The side to set it off as only being on; null when both have it. */
  changedOn: Side | null;
}) {
  const { assets } = useAssets();
  const asset = assets.get(path);
  const name = baseName(path);
  return (
    <button
      type="button"
      disabled={!asset}
      title={path}
      onClick={() => openAssetInViewer(path)}
      className="inline-flex max-w-full items-center gap-1.5 rounded-sm mono-value text-ink focus-visible:focus-ring focus-visible:outline-none enabled:hover:text-accent-ink disabled:text-ink-muted"
    >
      <Icon
        name={
          asset?.kind === "audio"
            ? "waveform"
            : asset?.kind === "image"
              ? "image"
              : asset?.kind === "video"
                ? "film"
                : "attach"
        }
        className="shrink-0 text-ink-muted"
      />
      <span className="truncate">
        {changedOn ? <Changed side={changedOn}>{name}</Changed> : name}
      </span>
    </button>
  );
}
