/** An element the size of what it is in. */
export function layerElement(name = ""): HTMLDivElement {
  const element = document.createElement("div");
  element.className = `fill ${name}`.trimEnd();
  return element;
}

type Mover = ParentNode & {
  moveBefore?: (node: Node, child: Node | null) => void;
};

/**
 * Puts `child` in `parent`, after what is there. Where the browser can, it moves without being taken out of the page,
 * which would stop a video and load a frame again.
 */
export function move(parent: Mover, child: Element) {
  if (child.parentNode === parent) {
    return;
  }
  if (parent.moveBefore && parent.isConnected && child.isConnected) {
    parent.moveBefore(child, null);
  } else {
    parent.append(child);
  }
}

/** Has a style that is already as it should be left alone, since most are the same from one frame to the next. */
export function style(element: HTMLElement, name: string, value: string) {
  if (element.style.getPropertyValue(name) !== value) {
    element.style.setProperty(name, value);
  }
}

export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    // A page that is not shown gets no frames, and still has to draw what it is asked for.
    const late = setTimeout(resolve, 60);
    requestAnimationFrame(() => {
      clearTimeout(late);
      resolve();
    });
  });
}

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** What an error says, for a person to read. */
export function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
