import { feedback } from "@/features/timeline/state";
import { useStore } from "@/lib/store";

/** What a drag comes to, in words beside the pointer. */
export function Bubble() {
  const bubble = useStore(feedback, (current) => current.bubble);
  if (!bubble) {
    return null;
  }
  const { text, more, x, y } = bubble;
  // On the other side of the pointer near the right of the window, where it would be cut off.
  const isLate = x > window.innerWidth - 240;
  return (
    <div
      role="status"
      className="pointer-events-none fixed z-60 flex items-center gap-2 bg-accent px-1.5 py-0.5 whitespace-nowrap text-on-accent shadow-popover"
      style={{
        left: x,
        top: y,
        transform: `translate(${isLate ? "calc(-100% - 14px)" : "14px"}, 16px)`,
      }}
    >
      <span className="mono-annotation whitespace-pre">{text}</span>
      {more && <span className="text-caption font-medium">{more}</span>}
    </div>
  );
}
