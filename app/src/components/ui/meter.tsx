import { cn } from "@/lib/utils";

/** How loud something is now, from 0 to 1. */
export function Meter({
  label,
  level,
  disabled = false,
  className,
}: {
  label: string;
  level: number;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <span
      role="meter"
      aria-label={label}
      aria-disabled={disabled || undefined}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={disabled ? 0 : level}
      className={cn(
        "h-1.5 w-12 shrink-0 overflow-hidden rounded-sm",
        disabled ? "border border-line bg-field" : "bg-line",
        className,
      )}
    >
      <span
        className="block h-full origin-left bg-accent"
        style={{ transform: `scaleX(${disabled ? 0 : level})` }}
      />
    </span>
  );
}
