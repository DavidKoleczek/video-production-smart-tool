import { Button } from "@/components/ui/button";
import { Icon, type IconName } from "@/components/ui/icon";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { AppSettings } from "@/connection/api";
import { useFiles } from "@/features/assets/assets";
import {
  browsing,
  choose,
  closeFilter,
  link,
  openFilter,
  startFolder,
} from "@/features/assets/browse";
import { REFERENCES, topOf, type Sort, type Top } from "@/features/assets/tree";
import { editor, setClosedFolders } from "@/features/editor/editor";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useStore } from "@/lib/store";

type View = AppSettings["asset_view"];

const VIEWS: { value: View; label: string; icon: IconName }[] = [
  { value: "list", label: "List", icon: "list" },
  { value: "details", label: "Details", icon: "details" },
  { value: "grid", label: "Grid", icon: "grid" },
];

const SORTS: { value: Sort; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest first" },
  { value: "kind", label: "Kind" },
];

/** The ways files come into a folder, for a menu; into the one the selection is in when it is left out. */
export function ImportItems({ folder }: { folder?: string }) {
  return (
    <>
      <MenuItem onClick={() => void choose(false, folder)}>
        <Icon name="import" />
        Import files
      </MenuItem>
      <MenuItem onClick={() => void choose(true, folder)}>
        <Icon name="folder" />
        Import a folder
      </MenuItem>
    </>
  );
}

/** The ways references come in: as files do, or by a link to a folder that stays where it is. */
export function ReferenceItems() {
  return (
    <>
      <ImportItems folder={REFERENCES} />
      <MenuItem onClick={() => void link()}>
        <Icon name="folder-link" />
        Link a folder
      </MenuItem>
    </>
  );
}

/** Shows what narrows the files down, or takes it away with what it was set to. */
export function FilterButton({ top }: { top: Top }) {
  const { assets } = useFiles(top);
  const filtering = useStore(browsing, (current) => current.filtering);
  if (assets.size === 0 && !filtering) {
    return null;
  }
  return (
    <Tooltip content="Filter files">
      <Button
        size="sm"
        icon
        aria-label="Filter files"
        aria-pressed={filtering}
        onClick={filtering ? closeFilter : openFilter}
      >
        <Icon name="search" />
      </Button>
    </Tooltip>
  );
}

/** One choice of several in a menu under a button. */
function Choice<Value extends string>({
  label,
  icon,
  value,
  onChange,
  options,
}: {
  label: string;
  icon: IconName;
  value: Value;
  onChange: (value: Value) => void;
  options: { value: Value; label: string; icon?: IconName }[];
}) {
  return (
    <Menu>
      <Tooltip content={label}>
        <MenuTrigger render={<Button size="sm" icon aria-label={label} />}>
          <Icon name={icon} />
        </MenuTrigger>
      </Tooltip>
      <MenuContent align="end" className="min-w-36">
        <MenuRadioGroup
          value={value}
          onValueChange={(next: Value) => onChange(next)}
        >
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} closeOnClick>
              <span className="flex items-center gap-2">
                {option.icon && <Icon name={option.icon} />}
                {option.label}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** What brings files in and organizes them: a new folder, their order, every folder closed or open, and the view. */
export function FileControls({ top }: { top: Top }) {
  const { folders } = useFiles(top);
  const { settings } = useSettings();
  const closed = useStore(editor, (current) => current.closedFolders);
  const looking = useStore(
    browsing,
    ({ query, kind }) => query.trim() !== "" || kind !== null,
  );
  const anyOpen = folders.some((folder) => !closed.has(folder));
  const allLabel = `${anyOpen || folders.length === 0 ? "Collapse" : "Expand"} all folders`;
  const view = VIEWS.find(({ value }) => value === settings.asset_view)!;
  const isReferences = top === REFERENCES;
  return (
    <div
      role="toolbar"
      aria-label={isReferences ? "References" : "Files"}
      className="flex h-8 shrink-0 items-center gap-0.5 border-b border-line px-1.5"
    >
      <Menu>
        <MenuTrigger render={<Button size="sm" />}>
          <Icon name={isReferences ? "add" : "import"} />
          {isReferences ? "Add" : "Import"}
        </MenuTrigger>
        <MenuContent>
          {isReferences ? <ReferenceItems /> : <ImportItems />}
        </MenuContent>
      </Menu>
      <span className="flex-1" />
      <Tooltip content="New folder">
        <Button
          size="sm"
          icon
          aria-label="New folder"
          onClick={() => startFolder()}
        >
          <Icon name="folder-add" />
        </Button>
      </Tooltip>
      <Choice
        label="Sort by"
        icon="sort"
        value={settings.asset_sort}
        onChange={(asset_sort) =>
          updateSettings((current) => ({ ...current, asset_sort }))
        }
        options={SORTS}
      />
      <Tooltip content={allLabel}>
        <Button
          size="sm"
          icon
          aria-label={allLabel}
          // What is looked for has every folder open until it is cleared.
          disabled={folders.length === 0 || looking}
          onClick={() =>
            setClosedFolders([
              ...[...closed].filter((folder) => topOf(folder) !== top),
              ...(anyOpen ? folders : []),
            ])
          }
        >
          <Icon
            name={
              anyOpen || folders.length === 0 ? "collapse-all" : "expand-all"
            }
          />
        </Button>
      </Tooltip>
      <Choice
        label={`View: ${view.label}`}
        icon={view.icon}
        value={view.value}
        onChange={(asset_view) =>
          updateSettings((current) => ({ ...current, asset_view }))
        }
        options={VIEWS}
      />
    </div>
  );
}
