import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";

/** A field that narrows a list to what is typed. Escape clears it, then leaves it. */
export function SearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What is looked through, for its hint and a screen reader. */
  label: string;
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <Icon
        name="search"
        className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-ink-muted"
      />
      <Input
        value={value}
        aria-label={label}
        placeholder={label}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            if (value) {
              onChange("");
            } else {
              event.currentTarget.blur();
            }
          }
        }}
        className="h-6 px-6.5 text-label font-normal"
      />
      {value && (
        <Button
          size="sm"
          icon
          aria-label="Clear"
          onClick={() => onChange("")}
          className="absolute top-0.5 right-0.5 size-5 text-ink-muted hover:text-ink"
        >
          <Icon name="close" />
        </Button>
      )}
    </div>
  );
}
