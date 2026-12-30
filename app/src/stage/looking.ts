import { describe } from "./dom.ts";
import { canvas, Drawing, fontsReady, tell, type Asked } from "./drawing.ts";
import type { StageProblem } from "./protocol.ts";

/** What came of it: a picture for each frame, in the order they were asked for. */
type Looked =
  /** As a PNG. */
  | { kind: "frame"; data: string }
  /** With what cannot be drawn as it should be. */
  | { kind: "done"; wrong: StageProblem[] }
  | { kind: "failed"; said: string };

declare global {
  interface Window {
    drawFrames?: (asked: Asked & { frames: number[] }) => void;
  }
}

window.drawFrames = (asked) => {
  drawAll(asked).then(
    (wrong) => tell({ kind: "done", wrong } satisfies Looked),
    (cause: unknown) =>
      tell({ kind: "failed", said: describe(cause) } satisfies Looked),
  );
};

async function drawAll(
  asked: Asked & { frames: number[] },
): Promise<StageProblem[]> {
  const drawing = new Drawing(asked);
  try {
    await fontsReady();
    for (const frame of asked.frames) {
      // Nothing that comes up after it, since the next one can be anywhere.
      const picture = drawing.at(frame, 0);
      await drawing.prepare(picture);
      await drawing.draw(picture);
      await drawing.paint(false);
      tell({ kind: "frame", data: await png() } satisfies Looked);
      drawing.tidy(picture, 0);
    }
    return drawing.wrong;
  } finally {
    drawing.dispose();
  }
}

async function png(): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) {
    throw new Error("The browser made no picture of a frame.");
  }
  return new Uint8Array(await blob.arrayBuffer()).toBase64();
}
