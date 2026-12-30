export type ClipTabId = "content" | "video" | "audio" | "effects" | "clip";

export type ClipTabCapabilities = {
  hasContent: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  hasEffects: boolean;
};

/** Ordered category tabs applicable to the currently selected clip or clips. */
export function availableClipTabs({
  hasContent,
  hasVideo,
  hasAudio,
  hasEffects,
}: ClipTabCapabilities): ClipTabId[] {
  const tabs: ClipTabId[] = [];
  if (hasContent) {
    tabs.push("content");
  }
  if (hasVideo) {
    tabs.push("video");
  }
  if (hasAudio) {
    tabs.push("audio");
  }
  if (hasEffects) {
    tabs.push("effects");
  }
  tabs.push("clip");
  return tabs;
}

/** The tab a user most likely wants first when selecting a clip of this kind. */
export function defaultClipTab(capabilities: ClipTabCapabilities): ClipTabId {
  if (capabilities.hasContent) {
    return "content";
  }
  if (capabilities.hasVideo) {
    return "video";
  }
  if (capabilities.hasAudio) {
    return "audio";
  }
  return "clip";
}

/**
 * Resolves the active tab: keeps the user's explicit tab choice when the current selection supports it, otherwise falls
 * back to the selection's natural primary tab.
 */
export function resolveClipTab(
  available: readonly ClipTabId[],
  fallback: ClipTabId,
  chosen: ClipTabId | null,
): ClipTabId {
  return chosen !== null && available.includes(chosen) ? chosen : fallback;
}

/**
 * Returning to a selection's natural default tab clears the sticky override so switching to a different clip kind
 * (such as from a video clip to a title clip) lands on that kind's primary tab automatically.
 */
export function nextChosenTab(
  picked: ClipTabId,
  fallback: ClipTabId,
): ClipTabId | null {
  return picked === fallback ? null : picked;
}
