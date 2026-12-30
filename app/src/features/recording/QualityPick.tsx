import { FormRow } from "@/components/ui/form-row";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import type { AppSettings } from "@/connection/api";
import { updateSettings, useSettings } from "@/features/settings/settings";

const LABELS: Record<AppSettings["record_quality"], string> = {
  highest: "Highest quality",
  high: "High quality",
  smaller: "Smaller files",
};
const FULL = "full";
const SIZES = [1440, 1080, 720];

/** Picks how recordings are made, which stays as it is for the next. */
export function QualityPick() {
  const { record_quality, record_fps, record_size, record_shrink } =
    useSettings().settings;
  const change = (next: Partial<AppSettings>) =>
    updateSettings((current) => ({ ...current, ...next }));
  const details = [
    record_size !== null ? `${record_size}p` : null,
    `${record_fps === 30 ? 30 : 60} fps`,
    record_shrink ? "Shrink" : null,
  ]
    .filter((each) => each !== null)
    .join(" · ");

  return (
    <div className="flex min-w-0 items-center gap-2">
      <Icon name="sliders" className="text-ink-muted" />
      <Popover>
        <PopoverTrigger
          aria-label={`Quality: ${LABELS[record_quality]}, ${details}`}
          title={`${LABELS[record_quality]} · ${details}`}
          className="flex h-7 min-w-0 flex-1 cursor-default items-center gap-1.5 rounded-sm border border-line-control bg-field px-2 text-left outline-none hover:border-ink-muted focus-visible:border-ink focus-visible:bg-panel focus-visible:focus-ring aria-expanded:border-ink aria-expanded:bg-panel"
        >
          <span className="shrink-0 text-label text-ink">
            {LABELS[record_quality]}
          </span>
          <span className="min-w-0 flex-1 truncate text-right mono-annotation text-ink-muted">
            {details}
          </span>
          <Icon name="chevron" className="text-ink-muted" />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="end"
          label="Recording quality"
          className="flex flex-col gap-1.5 p-3"
        >
          <FormRow label="Quality">
            <Segmented
              label="Quality"
              size="sm"
              value={record_quality}
              onChange={(record_quality) => change({ record_quality })}
              options={[
                { value: "highest", label: "Highest" },
                { value: "high", label: "High" },
                { value: "smaller", label: "Smaller files" },
              ]}
            />
          </FormRow>
          <FormRow label="Frame rate">
            <Segmented
              label="Frame rate"
              size="sm"
              value={record_fps === 30 ? "30" : "60"}
              onChange={(fps) => change({ record_fps: fps === "30" ? 30 : 60 })}
              options={[
                { value: "60", label: "60 fps" },
                { value: "30", label: "30 fps" },
              ]}
            />
          </FormRow>
          <FormRow label="Size">
            <Segmented
              label="Size"
              size="sm"
              value={record_size === null ? FULL : `${record_size}`}
              onChange={(size) =>
                change({ record_size: size === FULL ? null : Number(size) })
              }
              options={[
                { value: FULL, label: "Full" },
                ...SIZES.map((size) => ({
                  value: `${size}`,
                  label: `${size}p`,
                })),
              ]}
            />
          </FormRow>
          <hr className="-mx-3 my-1 border-line" />
          <div className="flex flex-col gap-1">
            <Switch
              checked={record_shrink}
              onChange={(record_shrink) => change({ record_shrink })}
              className="w-full shrink flex-row-reverse justify-between"
            >
              Shrink files after recording
            </Switch>
            <p className="w-0 min-w-full text-caption text-ink-muted">
              Makes video files several times smaller once you stop, which takes
              extra time.
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
