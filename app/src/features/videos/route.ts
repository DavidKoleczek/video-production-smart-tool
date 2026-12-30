import { useSyncExternalStore } from "react";

/** The video an address names after its `#`, as in `#/launch-film`; null when it names none. */
export function videoNamed(hash: string): string | null {
  const [, name] = /^#\/([^/]+)$/.exec(hash) ?? [];
  if (!name) {
    return null;
  }
  try {
    return decodeURIComponent(name);
  } catch {
    // A lone percent sign, which no address written here has.
    return name;
  }
}

const videoInAddress = () => videoNamed(window.location.hash);

/** Go to a video. With `instead`, going back does not lead to where the page was. */
export function goToVideo(id: string, instead = false) {
  const address = `#/${encodeURIComponent(id)}`;
  if (instead) {
    window.location.replace(address);
  } else {
    window.location.hash = address;
  }
}

/** Go to whichever video the app opens on. */
export function goToStart() {
  window.location.replace("#/");
}

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useVideoInAddress(): string | null {
  return useSyncExternalStore(subscribe, videoInAddress);
}
