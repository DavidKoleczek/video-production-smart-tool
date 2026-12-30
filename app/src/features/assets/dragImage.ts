const WIDTH = 200;

/**
 * Has a drag carry a picture of `row`, or of the `data-handle` in it, as it looks in its pane, with how many there are
 * when it stands for several.
 */
export function carryPicture(
  transfer: DataTransfer,
  row: HTMLElement,
  count = 1,
) {
  const ghost = document.createElement("div");
  // Off the page rather than hidden, since the browser takes its picture from what is laid out.
  ghost.className =
    "pointer-events-none fixed -top-250 left-0 flex min-h-7 items-center gap-2 rounded-sm border border-line bg-raised px-2 py-1 text-body text-ink";
  ghost.style.maxWidth = `${WIDTH}px`;
  const handle = row.querySelector("[data-handle]");
  const copy = (handle ?? row).cloneNode(true) as HTMLElement;
  copy
    .querySelectorAll("button, [data-toggle]")
    .forEach((control) => control.remove());
  // A tile's picture is as wide as the tile, and here it sits beside the name as in a list.
  copy
    .querySelector<HTMLElement>("[data-thumb]")
    ?.style.setProperty("width", "48px");
  if (!handle) {
    copy.removeAttribute("style");
    copy.className = "flex min-w-0 flex-1 items-center gap-2";
  }
  ghost.append(copy);
  if (count > 1) {
    const badge = document.createElement("span");
    badge.className =
      "mono-annotation shrink-0 rounded-sm bg-accent px-1.5 text-on-accent";
    badge.textContent = String(count);
    ghost.append(badge);
  }
  document.body.append(ghost);
  transfer.setDragImage(ghost, 12, 12);
  // The browser has taken it by the time the handler is done.
  setTimeout(() => ghost.remove());
}
