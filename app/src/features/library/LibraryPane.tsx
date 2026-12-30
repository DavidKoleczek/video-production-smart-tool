import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  MenuItem,
  MenuSeparator,
} from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import type { Component } from "@/connection/api";
import { carryPicture } from "@/features/assets/dragImage";
import { acrossRows } from "@/features/assets/tree";
import { DRAG_TYPE, dragged } from "@/features/editor/dragging";
import { apply, look, looking } from "@/features/library/browse";
import {
  dismissComponentsError,
  showComponent,
  useComponents,
} from "@/features/library/components";
import { ComponentTile } from "@/features/library/ComponentTile";
import { CopyDialog } from "@/features/library/CopyDialog";
import { Details } from "@/features/library/Details";
import { Reel, Stills } from "@/features/library/Pictures";
import { nameOnSheet } from "@/features/library/samples";
import { SearchField } from "@/features/library/SearchField";
import { sectionsOf, type Kind } from "@/features/library/sections";
import { usePlaces } from "@/features/library/usePlaces";
import { hasControl } from "@/lib/keys";
import { useStore } from "@/lib/store";
import type { StageProblem } from "@/stage/protocol";

const KINDS: { value: Kind; label: string }[] = [
  { value: "generator", label: "Graphics" },
  { value: "effect", label: "Effects" },
  { value: "transition", label: "Transitions" },
];

// How long the pictures have to show before a drawing stands for each component.
const PICTURES_MS = 4000;
const DOUBLE_MS = 500;

/** Whether there is a picture of it: what works on sound has none. */
const isSeen = ({ medium, problem }: Component) =>
  problem === null && medium === "picture";

const refOf = (target: EventTarget | null) =>
  (target as HTMLElement | null)?.closest<HTMLElement>("[data-ref]")?.dataset
    .ref ?? null;
const inButton = (event: MouseEvent | KeyboardEvent) =>
  (event.target as HTMLElement).closest("button") !== null;

/** What the open video can use besides its files: graphics, effects, and transitions, each as it looks. */
export function LibraryPane() {
  const { components, code, error } = useComponents();
  const { kind, query, picked } = useStore(looking);
  const content = useRef<HTMLDivElement>(null);
  const last = useRef({ ref: null as string | null, x: 0, y: 0, at: 0 });
  const [hovered, setHovered] = useState<Component | null>(null);
  const [menuOn, setMenuOn] = useState<Component | null>(null);
  const [copying, setCopying] = useState<Component | null>(null);
  const [problems, setProblems] = useState<StageProblem[]>([]);
  // Whether the stage draws: null until it has or was given long enough to.
  const [draws, setDraws] = useState<boolean | null>(null);

  const isLooking = query.trim() !== "";
  const sections = sectionsOf([...components.values()], kind, query);
  const shown = sections.flatMap((section) => section.components);
  const order = shown.map(({ ref }) => ref);
  const { places, height } = usePlaces(
    content,
    `${sections.map(({ id }) => id).join()} ${order.join()}`,
  );
  const component = shown.find(({ ref }) => ref === picked) ?? null;
  const stop = component?.ref ?? order[0];
  const brokenOf = (ref: string) =>
    problems
      .find(({ id }) => id === nameOnSheet(ref))
      // Where in the sheet it is says nothing to a person.
      ?.message.replace(/^In [^:]*: /, "") ?? null;

  useEffect(() => {
    const timer = setTimeout(
      () => setDraws((before) => before ?? false),
      PICTURES_MS,
    );
    return () => clearTimeout(timer);
  }, []);

  // One picked by the keys, or just made, is brought into view.
  useEffect(() => {
    if (picked === null) {
      return;
    }
    const tile = content.current?.querySelector<HTMLElement>(
      `[data-ref="${CSS.escape(picked)}"]`,
    );
    if (content.current?.contains(document.activeElement)) {
      tile?.focus();
    }
    tile?.scrollIntoView({ block: "nearest" });
  }, [picked, code]);

  const keys = (event: KeyboardEvent) => {
    if (
      !event.currentTarget.contains(event.target as Node) ||
      inButton(event) ||
      event.altKey ||
      hasControl(event)
    ) {
      return;
    }
    const at = order.indexOf(picked ?? "");
    const go = (ref: string | null | undefined) =>
      look({ picked: ref ?? picked ?? order[0] ?? null });
    const across = (way: 1 | -1) =>
      at < 0
        ? order[0]
        : acrossRows(
            places.map(({ ref, x, y }) => ({ path: ref, x, y })),
            order[at],
            way,
          );
    switch (event.key) {
      case "ArrowRight":
        go(order[at + 1]);
        break;
      case "ArrowLeft":
        go(order[Math.max(0, at - 1)]);
        break;
      case "ArrowDown":
        go(across(1));
        break;
      case "ArrowUp":
        go(across(-1));
        break;
      case "Home":
        go(order[0]);
        break;
      case "End":
        go(order.at(-1));
        break;
      case "Enter":
        if (component) {
          apply(component);
        }
        break;
      case "Escape":
        if (picked === null) {
          return;
        }
        look({ picked: null });
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // The first click shows what the component is, which can move its tile from under the second, so a double click is
  // told by where the pointer is rather than by what is there.
  const clicked = (event: MouseEvent) => {
    const { ref, x, y, at } = last.current;
    const isSecond =
      ref !== null &&
      event.timeStamp - at < DOUBLE_MS &&
      Math.hypot(event.clientX - x, event.clientY - y) < 4;
    last.current = {
      ref: isSecond || inButton(event) ? null : refOf(event.target),
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
    };
    const target = isSecond ? components.get(ref) : undefined;
    if (target) {
      event.stopPropagation();
      apply(target);
    }
  };

  const dragStarted = (event: DragEvent) => {
    const target = components.get(refOf(event.target) ?? "");
    const label = (event.target as HTMLElement).querySelector<HTMLElement>(
      "[data-label]",
    );
    if (!target || target.problem !== null || !label) {
      event.preventDefault();
      return;
    }
    dragged.set({ kind: "component", component: target });
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(DRAG_TYPE, target.ref);
    carryPicture(event.dataTransfer, label);
    setHovered(null);
  };

  return (
    <div className="contents" onClickCapture={clicked}>
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-line p-1.5">
        <SearchField
          label="Find in the library"
          value={query}
          onChange={(next) => look({ query: next })}
        />
        <Segmented
          label="Kind"
          size="sm"
          full
          className="w-full *:px-0.5"
          // Looking for something goes through every kind.
          value={isLooking ? null : kind}
          onChange={(next) => {
            look({ kind: next, query: "", picked: null });
            content.current?.parentElement?.scrollTo(0, 0);
          }}
          options={KINDS}
        />
      </div>
      {error && (
        <Notice onDismiss={dismissComponentsError} className="m-1.5 shrink-0">
          {error}
        </Notice>
      )}
      <ContextMenu>
        <ContextMenuTrigger
          onContextMenuCapture={(event) => {
            const target = components.get(refOf(event.target) ?? "") ?? null;
            if (target) {
              setMenuOn(target);
              look({ picked: target.ref });
            } else {
              // Nothing to offer between the tiles.
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <div
            ref={content}
            role="listbox"
            aria-label="Library"
            onClick={(event) =>
              !inButton(event) && look({ picked: refOf(event.target) })
            }
            onKeyDown={keys}
            onDragStart={dragStarted}
            onDragEnd={() => dragged.set(null)}
            className="relative min-h-full px-1 pb-4 select-none"
          >
            {sections.map(({ id, title, components: some }) => (
              <div key={id} role="group" aria-label={title} className="pt-2">
                <h3 className="px-1 pb-0.5 text-label text-ink-muted">
                  {title}
                </h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(50%,112px),1fr))]">
                  {some.map((each) => (
                    <ComponentTile
                      key={each.ref}
                      component={each}
                      picked={each.ref === picked}
                      stop={each.ref === stop}
                      broken={brokenOf(each.ref) !== null}
                      pictured={draws !== false && isSeen(each)}
                      onHover={(over) => setHovered(over ? each : null)}
                    />
                  ))}
                </div>
              </div>
            ))}
            {sections.length === 0 && isLooking && (
              <div className="flex flex-col items-start gap-1.5 p-2 text-ink-muted">
                Nothing in the library matches.
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => look({ query: "" })}
                >
                  Show all of it
                </Button>
              </div>
            )}
            <Stills
              components={shown.filter(isSeen)}
              places={places}
              height={height}
              onDrawn={() => setDraws(true)}
              onProblems={setProblems}
            />
            <Reel
              component={hovered && isSeen(hovered) ? hovered : null}
              places={places}
            />
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuOn?.problem === null && (
            <>
              <MenuItem onClick={() => apply(menuOn)}>
                <Icon name="add" />
                Use it here
              </MenuItem>
              <MenuItem onClick={() => setCopying(menuOn)}>
                <Icon name="copy" />
                Make your own copy
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          {menuOn && (
            <MenuItem onClick={() => void showComponent(menuOn.ref)}>
              <Icon name="link-out" />
              Show its folder
            </MenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {component && (
        <Details
          component={component}
          broken={brokenOf(component.ref)}
          onCopy={() => setCopying(component)}
        />
      )}
      <CopyDialog component={copying} onClose={() => setCopying(null)} />
    </div>
  );
}
