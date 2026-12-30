import type { ReactNode } from "react";

import { Section } from "@/components/ui/section";
import { useClosed } from "@/features/inspector/closed";
import { ResetButton } from "@/features/inspector/Row";
import { isChanged, resetSlots, type Slot } from "@/features/inspector/slots";

/** What scrolls under the inspector's heading. Its width stays the same whether or not there is more than fits. */
export function Body({
  inert,
  children,
}: {
  inert?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      inert={inert}
      // The room kept for the scrollbar is the margin at the end of each row.
      className="min-h-0 flex-1 scrollbar-gutter-stable overflow-y-auto [&>section>div]:pr-1 [&>section>header]:pr-1"
    >
      {children}
    </div>
  );
}

/** Values under a heading that closes, with one button to put all of them back while any is changed. */
export function Group({
  name,
  id = name,
  defaultOpen = true,
  badge,
  summary,
  slots = [],
  changed = false,
  onReset,
  aside,
  children,
}: {
  name: string;
  /** What it is remembered by as closed, where its name could be another's too. */
  id?: string;
  /** Whether the group starts open before the user toggles it. */
  defaultOpen?: boolean;
  /** Quiet count or state shown beside the group title. */
  badge?: ReactNode;
  /** Short readout shown while collapsed, such as "2x" or crop percentages. */
  summary?: ReactNode;
  /** What the heading's reset puts back. */
  slots?: Slot[];
  /** True when a non-slot value in the group differs from its default. */
  changed?: boolean;
  /** Resets any non-slot values alongside `slots`. */
  onReset?: () => void;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const [isClosed, setClosed] = useClosed(id, !defaultOpen);
  const canReset = changed || slots.some(isChanged);
  const reset = () => {
    if (slots.some(isChanged)) {
      resetSlots(slots, name);
    }
    onReset?.();
  };
  return (
    <Section
      title={name}
      changed={canReset}
      badge={badge}
      summary={summary}
      open={!isClosed}
      onOpenChange={(open) => setClosed(!open)}
      aside={
        <>
          {aside}
          {canReset && (
            // Aligned directly above each row's reset button.
            <ResetButton label={`all of ${name}`} onClick={reset} />
          )}
        </>
      }
    >
      <div className="flex flex-col gap-1.5">{children}</div>
    </Section>
  );
}

/** A fact that is not changed here, on the same line as the fields are. */
export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-6 items-center justify-between gap-3 px-0.5">
      <span className="shrink-0 text-label text-ink-muted">{label}</span>
      <span className="min-w-0 truncate mono-value text-ink">{children}</span>
    </div>
  );
}
