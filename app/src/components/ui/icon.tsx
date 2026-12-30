import { cn } from "@/lib/utils";

// Line icons on a 24 grid, stroked at 1.5 with square caps and miter joins. A leading "f:" fills the path instead.
const PATHS = {
  add: ["M12 4v16M4 12h16"],
  area: ["M4 4h16v16H4z", "M4 12l8-8M4 20L20 4M12 20l8-8"],
  arrow: ["M5 19L19 5", "M10 5h9v9"],
  "arrow-down": ["M12 4v15.5", "M5.5 13L12 19.5l6.5-6.5"],
  attach: [
    "M16.5 7v9a4.5 4.5 0 0 1-9 0V6.5a3 3 0 0 1 6 0V16a1.5 1.5 0 0 1-3 0V8",
  ],
  back: ["M10 5l-7 7 7 7", "M3 12h18"],
  board: ["M3 4.5h8v6.5H3zM13 4.5h8v6.5h-8zM3 13h8v6.5H3zM13 13h8v6.5h-8z"],
  box: ["M4 5.5h16v13H4z"],
  camera: ["M2.5 6.5h13v11h-13z", "M15.5 10.5l6-3.5v10l-6-3.5"],
  chat: ["M3 4.5h18v12.5h-9.5L7 21v-4H3z"],
  check: ["M4 12.5l5 5L20 6.5"],
  chevron: ["M6 9l6 6 6-6"],
  circle: ["M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z"],
  clock: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", "M12 7v5.5l3.5 2"],
  close: ["M5 5l14 14M19 5L5 19"],
  "collapse-all": ["M6.5 3.5L12 9l5.5-5.5", "M6.5 20.5L12 15l5.5 5.5"],
  columns: [
    "M3 4.5h18v15H3z",
    "M12 4.5v15",
    "M6 9h3M6 12.5h3M15 9h3M15 12.5h3",
  ],
  compare: ["M3 5h18v14H3z", "M12 2v20"],
  "computer-audio": [
    "M3 4.5h18v12H3z",
    "M8 20.5h8M12 16.5v4",
    "M8 9.5v2M12 7.75v5.5M16 9.5v2",
  ],
  copy: ["M8 8h12v12H8z", "M16 8V4H4v12h4"],
  crop: ["M7 2v15h15M2 7h15v15"],
  cut: [
    "M8.5 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    "M8.5 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
    "M8 8l12.5 10M8 16L20.5 6",
  ],
  delete: [
    "M3.5 6.5h17",
    "M9 6.5v-3h6v3",
    "M5.5 6.5l1 14h11l1-14",
    "M10 10.5v6M14 10.5v6",
  ],
  details: [
    "M3 5h7v5.5H3zM3 13.5h7V19H3z",
    "M13.5 6.25H21M13.5 9.25h4M13.5 14.75H21M13.5 17.75h4",
  ],
  draw: ["M3 17c2-7 5-9 7-4s4 3 6-2 3-5 5-3"],
  duck: ["M3 8h5l3 8h3l3-8h4"],
  effect: ["M12 3v5M12 16v5M3 12h5M16 12h5", "M12 9.5l2.5 2.5-2.5 2.5L9.5 12z"],
  eraser: ["M3.5 15L13 5.5l7.5 7.5-6 6H7.5z", "M9 9.5l7.5 7.5"],
  expand: ["M14 3h7v7", "M21 3l-7.5 7.5", "M10 21H3v-7", "M3 21l7.5-7.5"],
  "expand-all": ["M6.5 9L12 3.5 17.5 9", "M6.5 15l5.5 5.5 5.5-5.5"],
  export: ["M12 15V3M8 7l4-4 4 4", "M9 11H5v10h14V11h-4"],
  eye: [
    "M2 12c3-5.5 6.5-7 10-7s7 1.5 10 7c-3 5.5-6.5 7-10 7s-7-1.5-10-7z",
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
  "eye-off": [
    "M2 12c3-5.5 6.5-7 10-7s7 1.5 10 7c-3 5.5-6.5 7-10 7s-7-1.5-10-7z",
    "M4 20L20 4",
  ],
  file: ["M6 3h8l4 4v14H6z", "M14 3v4h4"],
  "file-edit": [
    "M11 21.5H5v-19h9.5L19 7v3.5",
    "M14 2.5V7.5h5",
    "M13.5 21.5V19l6-6 2.5 2.5-6 6z",
  ],
  film: [
    "M3 4.5h18v15H3z",
    "M7.5 4.5v15M16.5 4.5v15",
    "M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21",
  ],
  fit: ["M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5", "M8.5 8.5h7v7h-7z"],
  "fit-width": ["M3 5v14M21 5v14", "M6.5 12h11", "M9 9l-3 3 3 3M15 9l3 3-3 3"],
  folder: ["M2.5 4.5h7l2 2.5h10v12.5h-19z", "M2.5 10h19"],
  "folder-add": ["M2.5 4.5h7l2 2.5h10v12.5h-19z", "M12 10v6M9 13h6"],
  "folder-link": [
    "M2.5 4.5h7l2 2.5h10v12.5h-19z",
    "M9 16.5l5.5-5.5M10 11h4.5v4.5",
  ],
  fork: ["M7 3v18", "M7 14c0-5 10-3 10-9", "M14 6.5L17 3.5l3 3"],
  graphic: ["M4 20V9h4.5v11M9.75 20V4h4.5v16M15.5 20v-7H20v7", "M2.5 20h19"],
  grid: ["M3 3h18v18H3z", "M9 3v18M15 3v18M3 9h18M3 15h18"],
  grip: [
    "f:M8 5h2v2H8zM14 5h2v2h-2zM8 11h2v2H8zM14 11h2v2h-2zM8 17h2v2H8zM14 17h2v2h-2z",
  ],
  image: [
    "M3 4.5h18v15H3z",
    "M3 16l5-5 4.5 4.5 3-3L21 18",
    "f:M14.5 7.5H17V10h-2.5z",
  ],
  import: ["M12 3v12.5M8 11.5l4 4 4-4", "M8 8H5v13h14V8h-3"],
  insert: ["M12 3v11M8 10l4 4 4-4", "M3 15v5h6v-5M15 15v5h6v-5"],
  key: ["M12 5l7 7-7 7-7-7z"],
  "key-filled": ["f:M12 4l8 8-8 8-8-8z"],
  keyboard: [
    "M2.5 6h19v12h-19z",
    "M6 9.5h.5M9.5 9.5h.5M13 9.5h.5M16.5 9.5h.5M6 12.5h.5M17.5 12.5h.5M8.5 15h7",
  ],
  layers: ["M12 3l9 5-9 5-9-5z", "M3 12l9 5 9-5", "M3 16l9 5 9-5"],
  "link-out": ["M14 3.5h6.5V10", "M20.5 3.5l-9 9", "M18 14v6.5H3.5V6H10"],
  list: ["M4 6h16M4 12h16M4 18h16"],
  lock: ["M5 11h14v10H5z", "M8 11V8a4 4 0 0 1 8 0v3"],
  loop: [
    "M16.5 4.5l3 3-3 3",
    "M4 11V7.5h15.5",
    "M7.5 19.5l-3-3 3-3",
    "M20 13v3.5H4.5",
  ],
  magnet: ["M4 4h5v8a3 3 0 0 0 6 0V4h5v8a8 8 0 0 1-16 0z", "M4 8.5h5M15 8.5h5"],
  mark: ["M3 8V3h5M13 3h5v5M3 13v5h5", "f:M11.5 11.5l9 3.5-3.75 1.75L15 20.5z"],
  marker: ["M6 21V3.5", "M6 4h13l-3.5 4.5L19 13H6"],
  microphone: [
    "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z",
    "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7",
  ],
  minus: ["M4 12h16"],
  monitor: ["M3 4.5h18v12H3z", "M8 20.5h8M12 16.5v4"],
  moon: ["M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"],
  more: ["f:M4 11h2.5v2.5H4zM10.75 11h2.5v2.5h-2.5zM17.5 11H20v2.5h-2.5z"],
  move: [
    "M12 3v18M3 12h18",
    "M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3",
  ],
  music: [
    "M9 18V5.5l10-2V16",
    "M9 18a2.75 2.75 0 1 1-5.5 0A2.75 2.75 0 0 1 9 18z",
    "M19 16a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0z",
  ],
  paste: ["M8.5 5H5v16h14V5h-3.5", "M8.5 3.5h7v4h-7z"],
  pause: ["f:M6.5 5h4v14h-4zM13.5 5h4v14h-4z"],
  pin: ["M8.5 3.5h7", "M10 3.5V9l-3 4.5h10L14 9V3.5", "M12 13.5V21"],
  pinned: [
    "M8.5 3.5h7",
    "f:M10 3.5h4V9l3 4.5H7L10 9z",
    "M10 3.5V9l-3 4.5h10L14 9V3.5",
    "M12 13.5V21",
  ],
  play: ["f:M7.5 4.5v15l12-7.5z"],
  record: [
    "M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z",
    "f:M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  ],
  redo: ["M15 5l5 5-5 5", "M20 10H9.5a5.5 5.5 0 0 0 0 11H13"],
  rename: ["M4 20v-4.5L15.5 4 20 8.5 8.5 20z", "M12.5 7l4.5 4.5"],
  reset: ["M5 12a7 7 0 1 0 2.2-5.1", "M7.5 3v4.5H12"],
  save: ["M12 3.5v11.5", "M7 10.5l5 5 5-5", "M4 16.5v4h16v-4"],
  scene: [
    "M4 7v10M20 7v10",
    "M4 12h16",
    "M7.5 9L4 12l3.5 3M16.5 9l3.5 3-3.5 3",
  ],
  search: [
    "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
    "M15.5 15.5L21 21",
  ],
  select: ["M6 3v16l4.5-4.5 3 6.5 2.5-1-3-6.5H19z"],
  send: ["M12 20V4.5", "M5.5 11L12 4.5l6.5 6.5"],
  shape: ["M3 10h11v11H3z", "M20.5 9.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z"],
  "sidebar-left": ["M3 4.5h18v15H3z", "M9 4.5v15"],
  "sidebar-right": ["M3 4.5h18v15H3z", "M15 4.5v15"],
  sliders: ["M3 7h4M11 7h10M3 17h10M17 17h4", "M7 5h4v4H7zM13 15h4v4h-4z"],
  slip: ["M8 5v14M16 5v14", "M5.5 9L2.5 12l3 3M18.5 9l3 3-3 3", "M10.5 12h3"],
  sort: ["M7 4v15.5", "M3 15.5l4 4 4-4", "M13.5 6H21M13.5 12h5M13.5 18H16"],
  speaker: ["M3.5 9.5h4l5-4.5v14l-5-4.5h-4z", "M16 9a4.5 4.5 0 0 1 0 6"],
  "speaker-off": ["M3.5 9.5h4l5-4.5v14l-5-4.5h-4z", "M16 9.5l5 5M21 9.5l-5 5"],
  split: ["M12 3v18", "M8.5 7H3v10h5.5M15.5 7H21v10h-5.5"],
  "split-side": ["M3 4.5h18v15H3z", "M12 4.5v15"],
  "split-top": ["M3 4.5h18v15H3z", "M3 12h18"],
  "step-back": ["f:M18 5.5v13L9.5 12z", "M6.5 5.5v13"],
  "step-forward": ["f:M6 5.5v13l8.5-6.5z", "M17.5 5.5v13"],
  stop: ["M6 6h12v12H6z"],
  "stop-filled": ["f:M6 6h12v12H6z"],
  sun: [
    "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
    "M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8",
  ],
  terminal: ["M3 4.5h18v15H3z", "M7 9.5l3 2.5-3 2.5", "M12.5 15H17"],
  text: ["M5 5h14M12 5v15M9 20h6"],
  thought: [
    "M12 3a6 6 0 0 0-3.5 10.9V16.5h7v-2.6A6 6 0 0 0 12 3z",
    "M9.5 19.5h5M10.5 22h3",
  ],
  "to-end": ["f:M5 5v14l11-7z", "M18.5 5v14"],
  "to-start": ["f:M19 5v14L8 12z", "M5.5 5v14"],
  transition: ["M3 5v14l9-7z", "M21 5v14l-9-7z"],
  "trim-end": ["M15 4v16", "M15 7H3v10h12", "M18.5 9.5L21 12l-2.5 2.5"],
  "trim-start": ["M9 4v16", "M9 7h12v10H9", "M5.5 9.5L3 12l2.5 2.5"],
  undo: ["M9 5L4 10l5 5", "M4 10h10.5a5.5 5.5 0 0 1 0 11H11"],
  unlock: ["M5 11h14v10H5z", "M8 11V7.5a4 4 0 0 1 7.6-1.7"],
  version: [
    "M12 3.5a8.5 8.5 0 1 1-8 5.7",
    "M3.5 4.5V9.5H8.5",
    "M12 7.5V12l3.5 2",
  ],
  warning: ["M12 3l10 18H2z", "M12 10v5", "f:M11 17h2v2h-2z"],
  waveform: ["M4 10v4M8 6.5v11M12 3.5v17M16 8v8M20 10v4"],
  "zoom-in": [
    "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
    "M15.5 15.5L21 21",
    "M10.5 7.75v5.5M7.75 10.5h5.5",
  ],
  "zoom-out": [
    "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
    "M15.5 15.5L21 21",
    "M7.75 10.5h5.5",
  ],
} satisfies Record<string, string[]>;

export type IconName = keyof typeof PATHS;

/**
 * One of the app's icons in the current text color: 16 in dense rows, 20 in toolbars and buttons. An icon that
 * stands alone, with no text beside it to name it, takes a `label`.
 */
export function Icon({
  name,
  size = 16,
  label,
  className,
}: {
  name: IconName;
  size?: 16 | 20 | 24;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("block shrink-0", className)}
    >
      {PATHS[name].map((path) =>
        path.startsWith("f:") ? (
          <path
            key={path}
            d={path.slice(2)}
            fill="currentColor"
            stroke="none"
          />
        ) : (
          <path key={path} d={path} />
        ),
      )}
    </svg>
  );
}
