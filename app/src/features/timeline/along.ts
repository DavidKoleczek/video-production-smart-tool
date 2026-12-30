import { useLayoutEffect, type RefObject } from "react";

import { view } from "@/features/timeline/state";

/** Where a moment is, in whole pixels from the start of the video, so clips that touch have no seam between them. */
export const pixel = (time: number, scale: number) => Math.round(time * scale);

/**
 * Keep a layer that starts at the start of the video under the view as it scrolls, without React rendering what is on
 * it. `--from` on it is how far it is scrolled, for names that stay in view.
 */
export function useAlong(layer: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const place = () => {
      const { scale, from } = view.get();
      const x = pixel(from, scale);
      const style = layer.current?.style;
      style?.setProperty("transform", `translate3d(${-x}px, 0, 0)`);
      style?.setProperty("--from", String(x));
    };
    place();
    return view.subscribe(place);
  }, [layer]);
}
