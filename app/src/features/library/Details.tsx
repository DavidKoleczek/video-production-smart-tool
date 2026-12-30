import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import type { Component } from "@/connection/api";
import { useSelectedClips } from "@/features/editor/editor";
import { apply, look } from "@/features/library/browse";
import { showComponent } from "@/features/library/components";
import { isOwn, settingsOf } from "@/features/library/sections";
import { countLabel } from "@/lib/format";
import { lengthLabel } from "@/timeline/time";

/** What using it here does, by what is picked now. */
function labelOf({ kind }: Component, picked: number): string {
  switch (kind) {
    case "generator":
      return "Add at the playhead";
    case "effect":
      return picked === 0
        ? "Select a clip to put it on"
        : picked === 1
          ? "Put on the selected clip"
          : `Put on ${countLabel(picked, "clip")}`;
    case "transition":
      return "Put on the nearest cut";
  }
}

/** A problem without the path to the component's folder, which is most of it and is a click away. */
const withoutFolder = (problem: string, directory: string) =>
  problem.replaceAll(`${directory}/`, "").replaceAll(`${directory}\\`, "");

/** What a component is and what can be set on it, with what there is to do with it. */
export function Details({
  component,
  broken,
  onCopy,
}: {
  component: Component;
  /** What went wrong when it was drawn. */
  broken: string | null;
  onCopy: () => void;
}) {
  const picked = useSelectedClips().length;
  const { title, description, directory, duration, kind, params, problem } =
    component;
  return (
    <section
      aria-label={title}
      className="flex max-h-1/2 shrink-0 flex-col gap-2 overflow-y-auto border-t border-line px-3 pt-2 pb-3"
    >
      <header className="flex items-center gap-2">
        <h3 className="min-w-0 truncate font-medium">{title}</h3>
        {duration !== null && (
          <span className="shrink-0 mono-annotation text-ink-muted">
            {lengthLabel(duration)}
          </span>
        )}
        <span className="flex-1" />
        <Button
          size="sm"
          icon
          aria-label="Close"
          onClick={() => look({ picked: null })}
          className="-mr-1.5"
        >
          <Icon name="close" />
        </Button>
      </header>
      {problem !== null ? (
        <Notice title="It can't be used.">
          {withoutFolder(problem, directory)}
        </Notice>
      ) : (
        <>
          {broken !== null && (
            <Notice title="It could not be drawn.">{broken}</Notice>
          )}
          {description && <p>{description}</p>}
          {params.length > 0 && (
            <p className="text-ink-muted">
              <span className="text-ink">You can set: </span>
              {settingsOf(component)}
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-1.5">
        {problem === null && (
          <Button
            size="sm"
            variant="secondary"
            disabled={kind === "effect" && picked === 0}
            onClick={() => apply(component)}
          >
            <Icon name="add" />
            {labelOf(component, picked)}
          </Button>
        )}
        {isOwn(component) || problem !== null ? (
          <Button size="sm" onClick={() => void showComponent(component.ref)}>
            <Icon name="folder" />
            Show its folder
          </Button>
        ) : (
          <Button size="sm" onClick={onCopy}>
            <Icon name="copy" />
            Make your own copy
          </Button>
        )}
      </div>
    </section>
  );
}
