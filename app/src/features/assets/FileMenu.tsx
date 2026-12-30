import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/ui/icon";
import { Kbd } from "@/components/ui/kbd";
import { MenuItem, MenuSeparator } from "@/components/ui/menu";
import { AppError } from "@/connection/errors";
import { isFixed, linkAt, placeOf } from "@/features/assets/assets";
import {
  addToTimeline,
  browsing,
  clip,
  filesIn,
  folderAt,
  goToUses,
  paste,
  pastes,
  putInto,
  startFolder,
  startRename,
  takenWith,
} from "@/features/assets/browse";
import { ImportItems, ReferenceItems } from "@/features/assets/FileControls";
import { isHeld, report, showAsset } from "@/features/assets/organize";
import { REFERENCES, TOP, type Row, type Top } from "@/features/assets/tree";
import type { Use } from "@/features/assets/uses";
import { leftPane } from "@/features/editor/ui";
import { useOpenedVideo } from "@/features/video/video";
import { countLabel } from "@/lib/format";
import { keysLabel } from "@/lib/keys";
import { fileManager } from "@/lib/machine";
import { useStore } from "@/lib/store";
import { copyText } from "@/lib/utils";

function Item({
  icon,
  keys,
  onClick,
  disabled,
  danger = false,
  children,
}: {
  icon: IconName;
  keys?: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <MenuItem
      onClick={onClick}
      disabled={disabled}
      className={danger ? "text-danger" : undefined}
    >
      <Icon name={icon} />
      <span className="flex-1 pr-4">{children}</span>
      {keys && <Kbd>{keysLabel(keys)}</Kbd>}
    </MenuItem>
  );
}

async function copyPaths(paths: string[]) {
  const text = paths.map(placeOf).join("\n");
  if (!(await copyText(text))) {
    report(
      "The path was not copied.",
      new AppError("The app could not write to the clipboard."),
    );
  }
}

/** What can be done with `row`, or with all that is selected when it is one of several; or with nothing under it. */
export function FileMenu({
  top,
  row,
  order,
  uses: usesOf,
  onDelete,
}: {
  /** The folder all of what the tree shows is in. */
  top: Top;
  row: Row | null;
  /** The paths of what the tree shows, from top to bottom. */
  order: string[];
  uses: ReadonlyMap<string, Use[]>;
  onDelete: (paths: string[]) => void;
}) {
  const { directory } = useOpenedVideo();
  const held = useStore(browsing, (current) => current.clip);
  const folder = folderAt(row?.path ?? null);
  const taken = row ? takenWith(row.path, order) : [top];
  const one = taken.length === 1;
  const isBusy = row !== null && taken.some(isHeld);
  const isReferences = top === REFERENCES;
  const isLink = row !== null && linkAt(row.path)?.path === row.path;

  const making = (
    <Item
      icon="folder-add"
      disabled={linkAt(folder) !== undefined}
      onClick={() => startFolder(folder)}
    >
      New folder
    </Item>
  );
  const pasting = (
    <Item
      icon="paste"
      keys="Ctrl+V"
      disabled={!pastes(held, folder)}
      onClick={() => void paste(folder)}
    >
      Paste
    </Item>
  );
  const locating = (
    <>
      <Item icon="copy" onClick={() => void copyPaths(taken)}>
        Copy as path
      </Item>
      {one && (
        <Item
          icon="link-out"
          disabled={isBusy}
          onClick={() => void showAsset(taken[0])}
        >
          Open in {fileManager(directory)}
        </Item>
      )}
    </>
  );
  if (!row) {
    return (
      <>
        {isReferences ? <ReferenceItems /> : <ImportItems folder={TOP} />}
        {making}
        {pasting}
        <MenuSeparator />
        {locating}
      </>
    );
  }
  const files = filesIn(taken);
  const uses = files.flatMap((path) => usesOf.get(path) ?? []);
  return (
    <>
      {isReferences ? (
        <Item
          icon="import"
          disabled={isBusy}
          onClick={() => {
            void putInto(taken, TOP, true);
            leftPane.set("files");
          }}
        >
          Copy to Files
        </Item>
      ) : (
        <Item
          icon="add"
          keys={row.folder ? undefined : "Enter"}
          disabled={files.length === 0}
          onClick={() => addToTimeline(taken)}
        >
          {files.length > 1
            ? `Add ${files.length} to the timeline`
            : "Add to the timeline"}
        </Item>
      )}
      {uses.length > 0 && (
        <Item icon="select" onClick={() => goToUses(uses)}>
          {uses.length === 1
            ? "Select its clip"
            : `Select ${countLabel(uses.length, "clip")}`}
        </Item>
      )}
      <MenuSeparator />
      {one && row.folder && !linkAt(row.path) && (
        <>
          <ImportItems folder={folder} />
          {making}
          <MenuSeparator />
        </>
      )}
      <Item
        icon="cut"
        keys="Ctrl+X"
        disabled={isBusy || taken.every(linkAt)}
        onClick={() => clip(taken, true)}
      >
        Cut
      </Item>
      <Item
        icon="copy"
        keys="Ctrl+C"
        disabled={isBusy}
        onClick={() => clip(taken, false)}
      >
        Copy
      </Item>
      {one && (
        <>
          {pasting}
          <Item
            icon="rename"
            keys="F2"
            disabled={isBusy || isFixed(row.path)}
            onClick={() => startRename(row.path)}
          >
            Rename
          </Item>
          {!row.folder && making}
        </>
      )}
      <MenuSeparator />
      {locating}
      <MenuSeparator />
      <Item
        icon="delete"
        keys="Delete"
        danger={!isLink}
        disabled={isBusy || taken.every(isFixed)}
        onClick={() => onDelete(taken)}
      >
        {isLink && one ? "Unlink" : "Delete"}
      </Item>
    </>
  );
}
