import type { Component } from "@/connection/api";
import { createStore } from "@/lib/store";

/**
 * What is being dragged from a panel. The browser keeps what a drag carries from the page until it is dropped, and the
 * timeline shows where it would land long before.
 */
export type Dragged =
  | { kind: "assets"; paths: string[] }
  | { kind: "component"; component: Component }
  | null;

export const dragged = createStore<Dragged>(null);

/** The type a drag from a panel has, so other places can tell it from files of the computer's. */
export const DRAG_TYPE = "application/x-video-production";
