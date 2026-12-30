import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { WorkspacePicker } from "@/features/workspaces/WorkspacePicker";
import {
  refreshWorkspaces,
  useWorkspaces,
} from "@/features/workspaces/workspaces";
import { machineName } from "@/lib/paths";

/** The workspace the app shows, by its folder's name, opening those to switch to; its icon alone when narrow. */
export function WorkspaceSwitcher() {
  const { shown } = useWorkspaces();
  const [open, setOpen] = useState(false);
  const name = shown === null ? "Workspace" : machineName(shown);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Another app may have opened, or a folder gone, since they were read.
        if (next) {
          void refreshWorkspaces();
        }
      }}
    >
      <Tooltip content={shown ?? "Workspace"} disabled={open}>
        <PopoverTrigger
          render={
            <Button
              size="sm"
              aria-label={`Workspace: ${name}`}
              className="max-w-44"
            />
          }
        >
          <Icon name="folder" />
          <span className="min-w-0 truncate text-body font-medium max-[1000px]:hidden">
            {name}
          </span>
          <Icon name="chevron" className="text-ink-muted" />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        label="Workspaces"
        align="start"
        className="w-90 max-w-[calc(100vw-16px)]"
      >
        <p className="px-2 pt-1 pb-1.5 text-label text-ink-muted">Workspaces</p>
        <WorkspacePicker onPicked={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
