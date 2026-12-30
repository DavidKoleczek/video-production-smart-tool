import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import type { Component } from "@/connection/api";
import { apply, iconOf } from "@/features/library/browse";
import type { Kind } from "@/features/library/sections";
import { cn } from "@/lib/utils";

const GROUNDS: Record<Kind, string> = {
  generator: "bg-pastel-peach",
  effect: "bg-pastel-lilac",
  transition: "bg-pastel-blue",
};

/** A component as a picture of it over its name. The picture itself is drawn over the tiles, all in one. */
export function ComponentTile({
  component,
  picked,
  stop,
  broken,
  pictured,
  onHover,
}: {
  component: Component;
  picked: boolean;
  /** Whether it is the tile the Tab key stops at. */
  stop: boolean;
  /** Whether something went wrong as it was drawn. */
  broken: boolean;
  /** Whether a picture of it comes over the tile; a drawing stands for it otherwise. */
  pictured: boolean;
  onHover: (over: boolean) => void;
}) {
  const { ref, title, kind, problem } = component;
  const works = problem === null;
  return (
    <div
      role="option"
      aria-selected={picked}
      data-ref={ref}
      tabIndex={stop ? 0 : -1}
      draggable={works}
      onPointerEnter={(event) => event.pointerType !== "touch" && onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={cn(
        "group relative flex min-w-0 cursor-default flex-col gap-1 rounded-sm p-1 -outline-offset-2",
        picked ? "bg-accent-soft" : "hover:bg-hover",
      )}
    >
      <span
        data-picture={ref}
        className={cn(
          "grid aspect-video w-full place-items-center text-on-pastel",
          !works
            ? "bg-pastel-stone"
            : pictured
              ? "bg-on-pastel"
              : GROUNDS[kind],
        )}
      >
        {!(works && pictured) && <Icon name={iconOf(component)} size={20} />}
      </span>
      <span data-label className="flex min-w-0 items-center gap-1">
        {(!works || broken) && <Icon name="warning" className="text-danger" />}
        <span title={title} className="min-w-0 truncate text-label">
          {title}
        </span>
      </span>
      {works && (
        <Tooltip content="Use it here" side="right">
          <Button
            variant="secondary"
            size="sm"
            icon
            tabIndex={-1}
            aria-label={`Use ${title}`}
            onClick={() => apply(component)}
            onDoubleClick={(event) => event.stopPropagation()}
            className="absolute top-2 right-2 z-20 opacity-0 group-hover:opacity-100"
          >
            <Icon name="add" />
          </Button>
        </Tooltip>
      )}
    </div>
  );
}
