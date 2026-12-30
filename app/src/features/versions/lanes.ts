/** How far apart the lines beside the versions are, in pixels. */
export const LANE = 16;
const EDGE = 14;

/** Where a lane's line is, from the left. */
export const middle = (lane: number) => EDGE + lane * LANE;

/** The room that many lanes take, up to where the words start. */
export const gutterFor = (lanes: number) => middle(lanes - 1) + EDGE;
