import { callTool } from "@/connection/api";
import { describe } from "@/connection/errors";
import { fileNow, linkAt, listings, loadFiles } from "@/features/assets/assets";
import { showFolder } from "@/features/assets/browse";
import { topOf } from "@/features/assets/tree";
import { onceOpen } from "@/features/chat/changed";
import type { Place } from "@/features/chat/places";
import { select, showExported, showVideoAgain } from "@/features/editor/editor";
import { leftPane, openPane, say } from "@/features/editor/ui";
import { look } from "@/features/library/browse";
import { componentsNow, readComponents } from "@/features/library/components";
import { showPlanPreview } from "@/features/plan/store";
import { goToVideo } from "@/features/videos/route";
import { video } from "@/features/video/video";
import { baseName } from "@/lib/paths";

const isOpen = (id: string) => video.get()?.id === id;
const sayGone = (name: string) => say(`${name} is no longer there.`);

async function openFile(id: string, path: string) {
  const top = topOf(path);
  if (!fileNow(path)) {
    // It may have been made a moment ago.
    await loadFiles([top]);
    if (!isOpen(id)) {
      return;
    }
  }
  if (fileNow(path)) {
    select("asset", [path]);
    showPlanPreview();
  } else if (
    path === top ||
    linkAt(path)?.path === path ||
    listings[top].get().folders.includes(path)
  ) {
    showFolder(path);
  } else {
    sayGone(baseName(path));
  }
}

async function openExport(id: string, path: string) {
  try {
    const { files } = await callTool("list_exports", { video: id });
    if (!isOpen(id)) {
      return;
    }
    if (!files.includes(baseName(path))) {
      sayGone(baseName(path));
      return;
    }
  } catch (cause) {
    say(describe(cause));
    return;
  }
  // An export replaces the last of its name, so one that shows already is loaded again.
  showVideoAgain();
  showPlanPreview();
  requestAnimationFrame(() => isOpen(id) && showExported(path));
}

async function openComponent(ref: string) {
  const id = video.get()?.id;
  if (!componentsNow().has(ref)) {
    await readComponents();
    if (video.get()?.id !== id) {
      return;
    }
  }
  const component = componentsNow().get(ref);
  if (!component) {
    sayGone(baseName(ref));
    return;
  }
  leftPane.set("library");
  openPane("files");
  look({ kind: component.kind, query: "", picked: ref });
}

function show(place: Place) {
  switch (place.kind) {
    case "file":
      void openFile(place.video, place.path);
      break;
    case "export":
      void openExport(place.video, place.path);
      break;
    case "component":
      void openComponent(place.ref);
      break;
    case "video":
      showVideoAgain();
      showPlanPreview();
  }
}

/** Show what a chat links to where the app has it, in its own video when that is another one. */
export function openPlace(place: Place) {
  if (place.video === null || isOpen(place.video)) {
    show(place);
    return;
  }
  onceOpen(place.video, () => show(place));
  goToVideo(place.video);
}
