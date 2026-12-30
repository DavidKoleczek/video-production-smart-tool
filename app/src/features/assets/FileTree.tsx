import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@/components/ui/menu";
import type { AppSettings, Asset } from "@/connection/api";
import { linkAt, useFiles } from "@/features/assets/assets";
import {
  addToTimeline,
  allows,
  bring,
  browsing,
  carried,
  clip,
  dropClip,
  dropName,
  folderAt,
  keepName,
  mark,
  openFolder,
  paste,
  pick,
  play,
  putInto,
  startCarrying,
  startRename,
  stopCarrying,
  takenWith,
} from "@/features/assets/browse";
import { carryPicture } from "@/features/assets/dragImage";
import { hasFiles, readDrop } from "@/features/assets/drops";
import { FileItem } from "@/features/assets/FileItem";
import { FileMenu } from "@/features/assets/FileMenu";
import { INDENTS } from "@/features/assets/looks";
import { NameField } from "@/features/assets/NameField";
import { isHeld, organizing } from "@/features/assets/organize";
import {
  all,
  boxed,
  NOTHING,
  ranged,
  showing,
  stepped,
  these,
  toggled,
} from "@/features/assets/selection";
import {
  acrossRows,
  REFERENCES,
  runsOf,
  type Row,
  type Top,
} from "@/features/assets/tree";
import { useBox } from "@/features/assets/useBox";
import type { Use } from "@/features/assets/uses";
import { DRAG_TYPE } from "@/features/editor/dragging";
import { editor } from "@/features/editor/editor";
import { hasControl } from "@/lib/keys";
import { baseName, folderOf, splitName, withinAny } from "@/lib/paths";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// How long something is held over a closed folder before it opens.
const HOLD_MS = 600;
const NO_USES: Use[] = [];
const NONE: ReadonlySet<string> = new Set();

const pathOf = (target: EventTarget | null) =>
  (target as HTMLElement | null)?.closest<HTMLElement>("[data-path]")?.dataset
    .path ?? null;

function itemOf(list: HTMLElement | null, path: string): HTMLElement | null {
  return (
    list?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ??
    null
  );
}

/** Whether a drag copies. Option does on a Mac, where Control with a click is a right click. */
const isCopy = (event: DragEvent) => event.ctrlKey || event.altKey;

/**
 * The files as a file manager has them: folders that open and close, with files as lines or as tiles. A click shows a
 * file in the monitor. Ctrl and Shift with a click, the arrow keys, and a box drawn from blank space select. Entries
 * are dragged to the timeline or to another folder, or cut, copied, and pasted there, and files are dropped in from
 * outside. References do not go on the timeline, so what would put one there plays it.
 */
export function FileTree({
  top,
  rows,
  view,
  assets,
  uses,
  onDelete,
  children,
}: {
  /** The folder all of them are in. */
  top: Top;
  rows: Row[];
  view: AppSettings["asset_view"];
  /** The files by their paths, with those on their way in. */
  assets: ReadonlyMap<string, Asset>;
  uses: ReadonlyMap<string, Use[]>;
  onDelete: (paths: string[]) => void;
  /** Shows over the entries. */
  children?: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const { selection: kept, naming, clip: held } = useStore(browsing);
  const { arriving, sent, going } = useStore(organizing);
  const { linked } = useFiles(top);
  const isReferences = top === REFERENCES;
  // Something else that is picked in the editor has what is selected here step back.
  const steppedBack = useStore(
    editor,
    ({ selection }) => selection !== null && selection.kind !== "asset",
  );
  const order = rows.map(({ path }) => path);
  const byPath = new Map(rows.map((row) => [row.path, row]));
  const selection = showing(kept, order);
  const { lead } = selection;
  // The one stop the Tab key makes in the tree: where the keys last were, or the top.
  const stop = lead ?? order[0] ?? null;
  const cut = held?.cut ? new Set(held.paths) : NONE;

  // The folder a drop now would land in, and the closed one it is held over.
  const [into, setInto] = useState<string | null>(null);
  const over = useRef<{ path: string | null; timer: number }>({
    path: null,
    timer: 0,
  });
  // What the menu is about: the entry that was right clicked, or none for the space around them.
  const [menuOn, setMenuOn] = useState<string | null>(null);

  const { box, start, drew } = useBox(list, (adding) => {
    const before = adding ? selection : null;
    return {
      touch: (touched) => mark(boxed(before, touched)),
      end: (keep) =>
        keep ? pick(browsing.get().selection) : mark(before ?? NOTHING),
    };
  });

  // The keys move the focus with the selection, while the focus is in the tree and not in a name being typed.
  useEffect(() => {
    const element = list.current;
    const item = lead === null ? null : itemOf(element, lead);
    const focused = document.activeElement;
    if (!item || focused instanceof HTMLInputElement) {
      return;
    }
    if (element?.contains(focused)) {
      item.focus();
    }
    item.scrollIntoView({ block: "nearest" });
  }, [lead]);

  const toggle = (row: Row) => openFolder(row.path, !row.open);

  const clicked = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (
      !event.currentTarget.contains(target) ||
      target.closest("input, button") ||
      drew()
    ) {
      return;
    }
    const path = pathOf(target);
    const row = path === null ? undefined : byPath.get(path);
    if (!row) {
      pick(NOTHING);
      list.current?.focus();
    } else if (target.closest("[data-toggle]")) {
      toggle(row);
    } else if (event.shiftKey) {
      pick(ranged(selection, order, row.path, hasControl(event)));
    } else if (hasControl(event)) {
      pick(toggled(selection, row.path));
    } else {
      pick(these([row.path]));
      // The second click of a double click would close what the first opened.
      if (row.folder && event.detail < 2) {
        toggle(row);
      }
    }
  };

  const doubleClicked = (event: MouseEvent) => {
    const path = pathOf(event.target);
    if (
      path !== null &&
      byPath.get(path)?.folder === false &&
      !(event.target as HTMLElement).closest("input, button")
    ) {
      if (isReferences) {
        play(path);
      } else {
        addToTimeline([path]);
      }
    }
  };

  const menuOpened = (event: MouseEvent) => {
    // A name being typed keeps the menu a field has, to paste into it.
    if ((event.target as HTMLElement).closest("input") !== null) {
      event.stopPropagation();
      return;
    }
    const path = pathOf(event.target);
    setMenuOn(path);
    // A right click on an entry outside the selection selects it first, so the menu is about what looks picked.
    if (path !== null && !selection.paths.has(path)) {
      pick(these([path]));
    }
  };

  const go = (path: string | null, extend: boolean) => {
    if (path !== null) {
      pick(extend ? ranged(selection, order, path) : these([path]));
    }
  };

  /** The line above or below, which in a grid is by where the tiles are. */
  const vertical = (way: 1 | -1) => {
    if (view !== "grid" || lead === null) {
      return stepped(selection, order, way);
    }
    const placed = [
      ...list.current!.querySelectorAll<HTMLElement>("[data-path]"),
    ].map((item) => {
      const { left, top } = item.getBoundingClientRect();
      return { path: item.dataset.path!, x: left, y: top };
    });
    return acrossRows(placed, lead, way) ?? lead;
  };

  const keys = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (
      !event.currentTarget.contains(target) ||
      target.closest("input, button") ||
      event.altKey
    ) {
      return;
    }
    const command = hasControl(event);
    const at = lead === null ? undefined : byPath.get(lead);
    const picked = order.filter((path) => selection.paths.has(path));
    const next = stepped(selection, order, 1);
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    switch (command ? `Mod+${key}` : key) {
      case "ArrowDown":
        go(vertical(1), event.shiftKey);
        break;
      case "ArrowUp":
        go(vertical(-1), event.shiftKey);
        break;
      case "ArrowRight":
        if (at?.folder && !at.open) {
          toggle(at);
        } else if (view === "grid" || folderOf(next ?? "") === at?.path) {
          go(next, event.shiftKey);
        }
        break;
      case "ArrowLeft":
        if (at?.folder && at.open) {
          toggle(at);
        } else if (view === "grid" && !at?.folder) {
          go(stepped(selection, order, -1), event.shiftKey);
        } else if (at && folderOf(at.path) !== top) {
          go(folderOf(at.path), false);
        }
        break;
      case "Home":
        go(order[0] ?? null, event.shiftKey);
        break;
      case "End":
        go(order.at(-1) ?? null, event.shiftKey);
        break;
      case "Enter":
        if (at?.folder) {
          toggle(at);
        } else if (isReferences) {
          if (at) {
            play(at.path);
          }
        } else if (picked.length > 0) {
          addToTimeline(picked);
        }
        break;
      case " ":
        // One that shows in the monitor plays there before the key gets here.
        if (!at || !play(at.path)) {
          return;
        }
        break;
      case "Mod+a":
        pick(all(selection, order));
        break;
      case "Mod+x":
      case "Mod+c":
        if (picked.length > 0) {
          clip(takenWith(picked[0], order), key === "x");
        }
        break;
      case "Mod+v":
        void paste();
        break;
      case "Escape":
        if (cut.size > 0) {
          dropClip();
        } else if (picked.length > 0) {
          pick(NOTHING);
        } else {
          return;
        }
        break;
      case "F2":
        if (lead !== null) {
          startRename(lead);
        }
        break;
      // Keyboards without a Delete key, as on many Macs, delete with Command and Backspace, as Finder does.
      case "Delete":
      case "Mod+Backspace":
        if (
          picked.length === 0 ||
          event.shiftKey ||
          (command && !event.metaKey)
        ) {
          return;
        }
        onDelete(takenWith(picked[0], order).filter((path) => !isHeld(path)));
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  /** Note the entry something is held over, so a closed folder opens after a while. */
  const hold = (path: string | null) => {
    if (over.current.path === path) {
      return;
    }
    window.clearTimeout(over.current.timer);
    over.current = {
      path,
      timer:
        path === null || byPath.get(path)?.folder !== true
          ? 0
          : window.setTimeout(() => openFolder(path, true), HOLD_MS),
    };
  };
  const letGo = () => {
    hold(null);
    setInto(null);
  };

  const dragStarted = (event: DragEvent<HTMLElement>) => {
    const path = pathOf(event.target);
    const item = path === null ? null : itemOf(list.current, path);
    if (path === null || !item) {
      return;
    }
    const paths = takenWith(path, order);
    startCarrying(paths);
    event.dataTransfer.effectAllowed = "copyMove";
    event.dataTransfer.setData(DRAG_TYPE, paths.join("\n"));
    carryPicture(event.dataTransfer, item, paths.length);
  };

  const dragOver = (event: DragEvent) => {
    const files = hasFiles(event.dataTransfer);
    if (!files && !event.dataTransfer.types.includes(DRAG_TYPE)) {
      return;
    }
    const path = pathOf(event.target);
    const folder = folderAt(path);
    const copy = files || isCopy(event);
    hold(path);
    if (files ? !linkAt(folder) : allows(carried(), folder, copy)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = copy ? "copy" : "move";
      setInto(folder);
    } else {
      setInto(null);
    }
  };

  const dropped = (event: DragEvent) => {
    const folder = folderAt(pathOf(event.target));
    letGo();
    if (hasFiles(event.dataTransfer)) {
      event.preventDefault();
      if (!linkAt(folder)) {
        void readDrop(event.dataTransfer).then((what) => bring(what, folder));
      }
    } else if (allows(carried(), folder, isCopy(event))) {
      event.preventDefault();
      void putInto(carried(), folder, isCopy(event));
    }
  };

  const focusOn = (path: string) =>
    requestAnimationFrame(() => itemOf(list.current, path)?.focus());

  /** The name of an entry being typed, in place of the one it shows; none for the rest. */
  const nameField = (row: Row) => {
    if (naming?.path !== row.path) {
      return undefined;
    }
    const name = baseName(row.path);
    const [stem, extension] = row.folder ? [name, ""] : splitName(name);
    return (
      <NameField
        name={stem}
        extension={extension}
        onKeep={(typed, byKey) =>
          void keepName(typed).then((path) => {
            if (byKey && path !== null) {
              focusOn(path);
            }
          })
        }
        onDrop={(byKey) => {
          dropName();
          if (byKey && naming.kind === "rename") {
            focusOn(row.path);
          }
        }}
      />
    );
  };

  const entry = (row: Row) => {
    const { path } = row;
    return (
      <FileItem
        key={path}
        row={row}
        view={view}
        asset={assets.get(path)}
        link={linked.find((link) => link.path === path)}
        uses={uses.get(path) ?? NO_USES}
        arriving={arriving.has(path)}
        sent={sent.get(path)}
        picked={selection.paths.has(path) && (steppedBack ? "back" : true)}
        cut={withinAny(path, cut)}
        going={withinAny(path, going)}
        into={row.folder && into === path}
        stop={path === stop}
        naming={nameField(row)}
      />
    );
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger
        ref={list}
        role="tree"
        aria-label={isReferences ? "References" : "Files"}
        aria-multiselectable
        tabIndex={-1}
        onClick={clicked}
        onDoubleClick={doubleClicked}
        onContextMenuCapture={menuOpened}
        onKeyDown={keys}
        onPointerDown={start}
        onDragStart={dragStarted}
        onDragEnd={() => {
          stopCarrying();
          letGo();
        }}
        onDragOver={dragOver}
        onDragLeave={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            letGo();
          }
        }}
        onDrop={dropped}
        className={cn(
          "relative min-h-0 flex-1 overflow-y-auto pb-8 outline-none select-none",
          view === "list" ? "px-1.5 pt-2" : "px-1 pt-1",
          into === top && "ring-1 ring-accent ring-inset",
        )}
      >
        {children}
        {view !== "grid"
          ? rows.map(entry)
          : runsOf(rows).map((run) =>
              Array.isArray(run) ? (
                <div
                  key={`in ${folderOf(run[0].path)}`}
                  role="presentation"
                  style={{ paddingLeft: run[0].depth * INDENTS.grid }}
                  className="grid grid-cols-[repeat(auto-fill,minmax(min(50%,84px),1fr))] pb-1"
                >
                  {run.map(entry)}
                </div>
              ) : (
                entry(run)
              ),
            )}
        {box && (
          <div
            aria-hidden
            style={box}
            className="pointer-events-none absolute z-10 rounded-[2px] border border-accent bg-accent/15"
          />
        )}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <FileMenu
          top={top}
          row={menuOn === null ? null : (byPath.get(menuOn) ?? null)}
          order={order}
          uses={uses}
          onDelete={onDelete}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}
