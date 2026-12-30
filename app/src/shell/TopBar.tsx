import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import { LoadingMark } from "@/components/ui/loading-mark";
import { Segmented } from "@/components/ui/segmented";
import { Tooltip } from "@/components/ui/tooltip";
import { useActivity } from "@/features/chat/activity";
import { COMMANDS, type CommandName } from "@/features/editor/commands";
import {
  historyOpen,
  openPane,
  togglePane,
  type SidePane,
} from "@/features/editor/ui";
import { ExportControl } from "@/features/exporting/ExportControl";
import {
  isAhead,
  setWorkspaceMode,
  useWorkspaceMode,
} from "@/features/plan/store";
import type { WorkspaceMode } from "@/features/plan/types";
import { RecordControl } from "@/features/recording/RecordControl";
import { SettingsMenu } from "@/features/settings/SettingsMenu";
import { useSettings } from "@/features/settings/settings";
import { review } from "@/features/versions/reviewing";
import { VersionControl } from "@/features/versions/VersionControl";
import { VideoSwitcher } from "@/features/videos/VideoSwitcher";
import { video } from "@/features/video/video";
import { WorkspaceSwitcher } from "@/features/workspaces/WorkspaceSwitcher";
import { APP_NAME } from "@/lib/brand";
import { keysLabel } from "@/lib/keys";
import { useStore } from "@/lib/store";
import { AppMark } from "@/shell/Wordmark";

/** A command as a button: its name, its key, and what it does all come from the command. */
export function CommandButton({
  name,
  icon,
  disabled,
  pressed,
  className,
}: {
  name: CommandName;
  icon: IconName;
  disabled?: boolean;
  /** For one that turns something on and off, whether it is on. */
  pressed?: boolean;
  className?: string;
}) {
  const { label, keys, run } = COMMANDS[name];
  return (
    <Tooltip content={label} keys={keysLabel(keys[0])}>
      <Button
        size="sm"
        icon
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={run}
        className={className}
      >
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}

const PANES: {
  pane: SidePane;
  icon: IconName;
  command: CommandName;
  label: string;
}[] = [
  { pane: "files", icon: "sidebar-left", command: "filesPane", label: "Files" },
  {
    pane: "inspector",
    icon: "sliders",
    command: "inspectorPane",
    label: "Inspector",
  },
  { pane: "chat", icon: "sidebar-right", command: "chatPane", label: "Chat" },
];

/** What was done last, to take back or do again. */
function Steps() {
  const undoStep = useStore(video, (open) => open!.undo.at(-1));
  const redoStep = useStore(video, (open) => open!.redo.at(-1));
  return (
    <>
      <Tooltip
        content={undoStep ? `Undo ${undoStep.label.toLowerCase()}` : "Undo"}
        keys={keysLabel(COMMANDS.undo.keys[0])}
      >
        <Button
          size="sm"
          icon
          aria-label="Undo"
          disabled={!undoStep}
          onClick={COMMANDS.undo.run}
        >
          <Icon name="undo" />
        </Button>
      </Tooltip>
      <Tooltip
        content={redoStep ? `Redo ${redoStep.label.toLowerCase()}` : "Redo"}
        keys={keysLabel(COMMANDS.redo.keys[0])}
      >
        <Button
          size="sm"
          icon
          aria-label="Redo"
          disabled={!redoStep}
          onClick={COMMANDS.redo.run}
        >
          <Icon name="redo" />
        </Button>
      </Tooltip>
    </>
  );
}

function ModeSwitch() {
  const mode = useWorkspaceMode();
  const ahead = useStore(isAhead);
  // What differs between two versions is only to be seen in the view that has it.
  const differs = useStore(review, ({ plan }) => plan.length > 0);
  const isRecut = useStore(review, ({ changes }) => changes.length > 0);

  return (
    <Segmented<WorkspaceMode>
      label="Workspace mode"
      size="md"
      value={mode}
      onChange={setWorkspaceMode}
      options={[
        { value: "overview", label: "Overview" },
        {
          value: "plan",
          label: "Plan",
          dot: (ahead || differs) && mode !== "plan",
        },
        {
          value: "timeline",
          label: "Timeline",
          dot: isRecut && mode !== "timeline",
        },
      ]}
    />
  );
}

function PaneButtons() {
  const { settings } = useSettings();
  const isHistoryOpen = useStore(historyOpen);
  const mode = useWorkspaceMode();
  const { runs } = useActivity();
  const isWorkedOn = runs.some(({ status }) => status === "running");
  return PANES.map(({ pane, icon, command, label }) => {
    const pressed =
      pane === "chat"
        ? settings.chat.open && !isHistoryOpen
        : pane === "inspector"
          ? mode === "timeline" && settings.inspector.open
          : settings[pane].open;
    const onClick = () => {
      if (pane === "inspector" && mode !== "timeline") {
        setWorkspaceMode("timeline");
        openPane("inspector");
        return;
      }
      togglePane(pane);
    };
    // The chat says so itself while it is open.
    const isWorking = pane === "chat" && isWorkedOn && !pressed;
    return (
      <Tooltip
        key={pane}
        content={isWorking ? "Chat, with an agent at work" : label}
        keys={keysLabel(COMMANDS[command].keys[0])}
      >
        <Button
          size="sm"
          icon
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className="relative"
        >
          <Icon name={icon} />
          {isWorking && (
            <span className="absolute -top-0.5 -right-0.5 bg-panel p-px">
              <LoadingMark size={8} />
            </span>
          )}
        </Button>
      </Tooltip>
    );
  });
}

function Divider() {
  return <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;
}

/** The bar along the top: the workspace and video on the left, mode switch in the middle, history and panes on the right. */
export function TopBar() {
  const isOpen = useStore(video, (open) => open !== null);
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel pr-2 pl-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <AppMark label={APP_NAME} />
        <Divider />
        <WorkspaceSwitcher />
        <span aria-hidden className="-mx-1 shrink-0 text-ink-faint">
          /
        </span>
        <VideoSwitcher />
      </div>
      {isOpen && <ModeSwitch />}
      <div className="flex shrink-0 items-center justify-end gap-2 xl:flex-1">
        <RecordControl />
        <ExportControl />
        {isOpen && (
          <>
            <Divider />
            <Steps />
            <Divider />
            <VersionControl />
            <Divider />
            <PaneButtons />
          </>
        )}
        <SettingsMenu />
      </div>
    </header>
  );
}
