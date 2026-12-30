import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import type { ReactNode, Ref } from "react";

import { cn } from "@/lib/utils";

/**
 * Overlay scroll area built on Base UI: native scrolling with a quiet floating pill thumb that stays out of the way
 * until the pointer hovers or scrolls, with no reserved gutter or layout shift.
 */
export function ScrollArea({
  children,
  className,
  viewportClassName,
  contentClassName,
  orientation = "vertical",
  hidden,
  viewportRef,
  onScroll,
}: {
  children: ReactNode;
  className?: string;
  viewportClassName?: string;
  contentClassName?: string;
  orientation?: "vertical" | "horizontal" | "both";
  hidden?: boolean;
  /** The element that scrolls. */
  viewportRef?: Ref<HTMLDivElement>;
  onScroll?: () => void;
}) {
  const showVertical = orientation === "vertical" || orientation === "both";
  const showHorizontal = orientation === "horizontal" || orientation === "both";

  return (
    <ScrollAreaPrimitive.Root
      hidden={hidden}
      className={cn("relative min-h-0 min-w-0 overflow-hidden", className)}
    >
      <ScrollAreaPrimitive.Viewport
        ref={viewportRef}
        onScroll={onScroll}
        className={cn(
          "size-full overscroll-contain outline-none",
          viewportClassName,
        )}
      >
        <ScrollAreaPrimitive.Content
          style={!showHorizontal ? { minWidth: 0, width: "100%" } : undefined}
          className={cn("min-w-0", contentClassName)}
        >
          {children}
        </ScrollAreaPrimitive.Content>
      </ScrollAreaPrimitive.Viewport>
      {showVertical && (
        <ScrollAreaPrimitive.Scrollbar
          orientation="vertical"
          className="pointer-events-none z-20 flex w-2.5 justify-center py-1.5 opacity-0 transition-opacity delay-300 duration-200 data-hovering:pointer-events-auto data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:pointer-events-auto data-scrolling:opacity-100 data-scrolling:delay-0"
        >
          <ScrollAreaPrimitive.Thumb className="w-1.25 rounded-full bg-ink/18 transition-[background-color,width] duration-150 hover:w-1.75 hover:bg-ink/35 active:w-1.75 active:bg-ink/45" />
        </ScrollAreaPrimitive.Scrollbar>
      )}
      {showHorizontal && (
        <ScrollAreaPrimitive.Scrollbar
          orientation="horizontal"
          className="pointer-events-none z-20 flex h-2.5 items-center px-1.5 opacity-0 transition-opacity delay-300 duration-200 data-hovering:pointer-events-auto data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:pointer-events-auto data-scrolling:opacity-100 data-scrolling:delay-0"
        >
          <ScrollAreaPrimitive.Thumb className="h-1.25 rounded-full bg-ink/18 transition-[background-color,height] duration-150 hover:h-1.75 hover:bg-ink/35 active:h-1.75 active:bg-ink/45" />
        </ScrollAreaPrimitive.Scrollbar>
      )}
      {showVertical && showHorizontal && <ScrollAreaPrimitive.Corner />}
    </ScrollAreaPrimitive.Root>
  );
}
