import { evaluate, type Picture } from "../timeline/evaluate.ts";
import { timeOf } from "../timeline/time.ts";
import { Canvases } from "./canvases.ts";
import { DecodedVideoFrames } from "./decoded.ts";
import { VideoPool } from "./frames.ts";
import type { Kit } from "./kit.ts";
import { Library } from "./library.ts";
import { Problems } from "./problems.ts";
import type { StageProblem, ToStage } from "./protocol.ts";
import { Scene } from "./scene.ts";

/** What to draw, and how large. */
export type Asked = Omit<Extract<ToStage, { type: "show" }>, "type"> & {
  /** The URL the video's own components are under, when they are not those among its files. */
  own?: string;
  width: number;
  height: number;
};

/** A canvas that the elements in it can be drawn into: https://github.com/WICG/html-in-canvas. */
type Drawable = HTMLCanvasElement & { requestPaint: () => void };
type Drawer = CanvasRenderingContext2D & {
  drawElementImage: (
    element: Element,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void;
};

declare global {
  interface Window {
    /** Put here by whoever opened the page, which it is told through. */
    exported?: (message: string) => void;
    /** Has the page of a component get ready to be drawn before its scripts run. */
    watchCanvases?: (realm: Window & typeof globalThis) => void;
  }
}

const PAINT_MS = 10_000;

export const canvas = document.getElementById("picture") as Drawable;
const stage = document.getElementById("canvas")!;
const canvases = new Canvases(canvas);
window.watchCanvases = (realm) => canvases.watch(realm);

export const pen = () => canvas.getContext("2d", { alpha: false }) as Drawer;

export const tell = (message: object) =>
  window.exported?.(JSON.stringify(message));

/** Resolves once the fonts most text is in are there, since text is measured as it is drawn. */
export const fontsReady = () =>
  Promise.allSettled([
    document.fonts.load('16px "Geist Variable"'),
    document.fonts.load('16px "Geist Mono Variable"'),
  ]);

/** A video whose frames are drawn into the canvas, any of them and in any order. */
export class Drawing {
  readonly kit: Kit;
  readonly #asked: Asked;
  readonly #scene: Scene;
  #wrong: StageProblem[] = [];

  constructor(asked: Asked) {
    if (!("requestPaint" in canvas) || !("drawElementImage" in pen())) {
      throw new Error(
        "The browser is too old to draw a video with. Update Chrome, or Edge when there is no Chrome, and try again.",
      );
    }
    this.#asked = asked;
    const videos = new VideoPool();
    this.kit = {
      document: asked.document,
      library: new Library(),
      problems: new Problems((problems) => {
        this.#wrong = problems;
      }),
      videos,
      playing: false,
      videoFrames: (url, name, frame) =>
        new DecodedVideoFrames(videos, url, name, frame),
    };
    const { components, files, code, modified = {}, media, own } = asked;
    this.kit.library.update(components, files, code, modified, media, own);
    this.#setUp();
    this.#scene = new Scene(this.kit, stage);
  }

  /** What cannot be drawn as it should be, in what was drawn so far. */
  get wrong(): StageProblem[] {
    this.kit.problems.tell();
    return this.#wrong;
  }

  /** What there is to draw in `frame`, and which clips come up within `near` seconds. */
  at(frame: number, near: number): Picture {
    const { document: video, sequence } = this.#asked;
    return evaluate(video, sequence, timeOf(frame, video.fps), near);
  }

  prepare(picture: Picture): Promise<unknown> {
    return Promise.all(this.#scene.prepare(picture));
  }

  /** Lays `picture` out on the stage, once all of it is prepared. */
  async draw(picture: Picture) {
    await Promise.all(this.#scene.draw(picture, 0, 0).drawing);
    // A letter outside the fonts' first part has its own file, read once it is drawn, and is then another width.
    if (document.fonts.status === "loading") {
      await document.fonts.ready;
      await Promise.all(this.#scene.draw(picture, 0, 0).drawing);
    }
  }

  /** Draws what is on the stage now into the canvas, `limited` to the brightness that videos have. */
  async paint(limited: boolean) {
    await canvases.show();
    const { width, height } = this.#asked;
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(
        () => reject(new Error("The browser stopped drawing.")),
        PAINT_MS,
      );
      // Only then is what is drawn that of now.
      canvas.addEventListener(
        "paint",
        () => {
          clearTimeout(late);
          try {
            const drawer = pen();
            drawer.filter = limited ? "url(#limited)" : "none";
            // The background may be see-through, and the frame before is still there.
            drawer.fillRect(0, 0, width, height);
            drawer.drawElementImage(stage, 0, 0, width, height);
            resolve();
          } catch (cause) {
            reject(cause as Error);
          }
        },
        { once: true },
      );
      canvas.requestPaint();
    });
  }

  /** Lets go of what is far from `picture`, and gets what comes up `toward` it ready. */
  tidy(picture: Picture, toward: number) {
    this.#scene.tidy(picture, toward);
  }

  dispose() {
    this.#scene.dispose();
  }

  #setUp() {
    const { document: video, width, height } = this.#asked;
    // The one or the other makes what is in it drawable, by how old the browser is.
    canvas.setAttribute("layoutsubtree", "");
    canvas.setAttribute("content", "drawable");
    stage.setAttribute("drawable", "");
    canvas.width = width;
    canvas.height = height;
    for (const { style } of [canvas, stage]) {
      style.width = `${video.canvas.width}px`;
      style.height = `${video.canvas.height}px`;
    }
    stage.style.background = video.canvas.background;
  }
}
