import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Notice } from "@/components/ui/notice";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { HotkeyField } from "@/features/recording/HotkeyField";
import { MediaModelFields } from "@/features/settings/MediaModelFields";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { SkillDialog } from "@/features/windows-app/SkillDialog";
import {
  VersionAndUpdate,
  WindowsAppSettings,
} from "@/features/windows-app/WindowsAppSettings";
import {
  refreshWindowsApp,
  useWindowsApp,
} from "@/features/windows-app/windowsApp";
import { APP_NAME, VERSION } from "@/lib/brand";

/**
 * What is about the app itself: its theme, what agents make things with and leave, the hotkey that records, what the
 * Windows app keeps when it runs the server, and the version.
 */
export function SettingsMenu() {
  const { settings, error } = useSettings();
  const { app: windowsApp } = useWindowsApp();
  const newer = windowsApp?.update ?? null;
  const label = newer === null ? "Settings" : `Settings (${newer} is out)`;
  const [open, setOpen] = useState(false);
  // Outside the menu, which closes as a dialog opens.
  const [choosingSkill, setChoosingSkill] = useState(false);
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(opening) => {
          setOpen(opening);
          if (opening && windowsApp) {
            void refreshWindowsApp();
          }
        }}
      >
        <Tooltip content={label}>
          <PopoverTrigger
            render={
              <Button size="sm" icon aria-label={label} className="relative" />
            }
          >
            <Icon name="more" />
            {newer !== null && (
              <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-accent" />
            )}
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          label="Settings"
          className="max-h-(--available-height) w-72 overflow-y-auto"
        >
          <div className="px-2 pt-2 pb-2.5">
            <p className="mb-1.5 text-label text-ink-muted">Theme</p>
            <Segmented
              label="Theme"
              size="sm"
              full
              value={settings.theme}
              onChange={(theme) =>
                updateSettings((current) => ({ ...current, theme }))
              }
              options={[
                { value: "dark", label: "Dark", icon: "moon" },
                { value: "light", label: "Light", icon: "sun" },
                { value: "system", label: "System", icon: "monitor" },
              ]}
            />
          </div>
          <MediaModelFields />
          <Switch
            checked={settings.export_when_done}
            onChange={(export_when_done) =>
              updateSettings((current) => ({ ...current, export_when_done }))
            }
            className="flex h-7 px-2"
          >
            Export when an agent is done
          </Switch>
          <HotkeyField />
          {windowsApp && (
            <WindowsAppSettings
              windowsApp={windowsApp}
              onChooseSkill={() => {
                setOpen(false);
                setChoosingSkill(true);
              }}
            />
          )}
          {error && <Notice className="mx-1 mb-1">{error}</Notice>}
          <hr className="-mx-1 my-1 border-line" />
          {windowsApp ? (
            <VersionAndUpdate
              label={VERSION ? `v${VERSION}` : APP_NAME}
              windowsApp={windowsApp}
            />
          ) : (
            <p className="flex h-6 items-center px-2 mono-annotation text-ink-muted">
              {VERSION ? `${APP_NAME} ${VERSION}` : APP_NAME}
            </p>
          )}
        </PopoverContent>
      </Popover>
      {choosingSkill && windowsApp && (
        <SkillDialog
          installed={windowsApp.skill}
          onClose={() => setChoosingSkill(false)}
        />
      )}
    </>
  );
}
