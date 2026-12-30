import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";

import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** A box that is ticked or not, for picking one of several things. A click a little beside it counts too. */
export function Checkbox({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <CheckboxPrimitive.Root
      checked={checked}
      aria-label={label}
      onCheckedChange={(next) => onChange(next)}
      className={cn(
        "relative grid size-5 place-items-center rounded-sm border border-line-control bg-field text-on-accent after:absolute after:-inset-2 focus-visible:focus-ring focus-visible:outline-none data-checked:border-accent data-checked:bg-accent",
        className,
      )}
    >
      <CheckboxPrimitive.Indicator>
        <Icon name="check" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
