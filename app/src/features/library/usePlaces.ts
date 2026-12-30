import { useLayoutEffect, useState, type RefObject } from "react";

import { SHAPE, type Place } from "@/features/library/samples";

type Places = { places: Place[]; height: number };

/**
 * Where each `data-picture` in `content` is and how large, and how high a sheet over all of them is. They are measured
 * again as `content` changes its size, and as `laid`, which says what is in it, changes.
 */
export function usePlaces(
  content: RefObject<HTMLElement | null>,
  laid: string,
): Places {
  const [measured, setMeasured] = useState<Places>({ places: [], height: 0 });

  useLayoutEffect(() => {
    const element = content.current!;
    const measure = () => {
      const from = element.getBoundingClientRect();
      const places = [
        ...element.querySelectorAll<HTMLElement>("[data-picture]"),
      ].map((picture) => {
        const { left, top, width } = picture.getBoundingClientRect();
        const ref = picture.dataset.picture!;
        return { ref, x: left - from.left, y: top - from.top, width };
      });
      setMeasured({
        places,
        // A sheet is as wide as its height makes it, and has to reach the last column.
        height: Math.max(from.height, from.width / SHAPE),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [content, laid]);

  return measured;
}
