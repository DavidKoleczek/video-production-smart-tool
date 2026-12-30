import { useEffect, useRef } from "react";

import type { Reference } from "@/connection/api";
import { hint, unhint } from "@/features/feedback/references";

/** Picks out what `references` are about on the timeline while the pointer is on what stands for them. */
export function useHinting(references: Reference[]) {
  const hovered = useRef(false);
  const leave = () => {
    if (hovered.current) {
      hovered.current = false;
      unhint();
    }
  };
  // One that is taken away has no pointer leaving it.
  useEffect(
    () => () => {
      if (hovered.current) {
        unhint();
      }
    },
    [],
  );
  return {
    enter: () => {
      hovered.current = true;
      hint(references);
    },
    leave,
  };
}
