// How long a video that shows a canvas has to have its picture, which takes a few milliseconds when it is on screen.
const SHOWN_MS = 500;
// What a component may have set on a canvas that changes how it looks, besides its size and its place.
const LOOKS = [
  "background",
  "border",
  "border-radius",
  "box-shadow",
  "box-sizing",
  "clip-path",
  "filter",
  "mask",
  "mix-blend-mode",
  "object-fit",
  "object-position",
  "opacity",
  "outline",
  "padding",
  "rotate",
  "scale",
  "transform",
  "transform-origin",
  "translate",
  "visibility",
  "z-index",
];

type Realm = Window & typeof globalThis;

/** Makes a stream of the pictures written to it. Only Chrome and Edge have it, so TypeScript does not. */
declare const MediaStreamTrackGenerator: new (options: {
  kind: "video";
}) => MediaStreamTrack & { writable: WritableStream<VideoFrame> };

/** A video that shows what a canvas has, in its place. */
class StandIn {
  readonly #canvas: HTMLCanvasElement;
  readonly #video: HTMLVideoElement;
  readonly #writer: WritableStreamDefaultWriter<VideoFrame>;
  #count = 0;
  /** What the canvas's own `visibility` was set to before it was hidden. */
  #visibility = "";

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#video = canvas.ownerDocument.createElement("video");
    this.#video.muted = true;
    const track = new MediaStreamTrackGenerator({ kind: "video" });
    this.#writer = track.writable.getWriter();
    this.#video.srcObject = new MediaStream([track]);
  }

  /** Has it show what the canvas has now, and resolves once it does. */
  async show() {
    const canvas = this.#canvas;
    const video = this.#video;
    // Hidden with a priority nothing else gives it, so what a component set since is told apart.
    if (canvas.style.getPropertyPriority("visibility") === "important") {
      canvas.style.setProperty("visibility", this.#visibility);
    }
    if (video.previousSibling !== canvas) {
      canvas.after(video);
      void video.play().catch(() => {});
    }
    const realm = canvas.ownerDocument.defaultView!;
    const looks = realm.getComputedStyle(canvas);
    const isSeen =
      canvas.width > 0 &&
      canvas.height > 0 &&
      canvas.checkVisibility({ visibilityProperty: true });
    video.style.cssText = `position: absolute; margin: 0; max-width: none; max-height: none; pointer-events: none; display: ${isSeen ? "block" : "none"}`;
    video.style.left = `${canvas.offsetLeft}px`;
    video.style.top = `${canvas.offsetTop}px`;
    video.style.width = looks.width;
    video.style.height = looks.height;
    for (const name of LOOKS) {
      video.style.setProperty(name, looks.getPropertyValue(name));
    }
    this.#visibility = canvas.style.visibility;
    canvas.style.setProperty("visibility", "hidden", "important");
    if (!isSeen) {
      return;
    }
    // Its first picture is on nothing but black for as long as it is the only one.
    const times = this.#count === 0 ? 2 : 1;
    for (let time = 0; time < times; time += 1) {
      await this.#put();
    }
  }

  async #put() {
    this.#count += 1;
    const shown = new Promise<void>((resolve) => {
      const late = setTimeout(resolve, SHOWN_MS);
      this.#video.requestVideoFrameCallback(() => {
        clearTimeout(late);
        resolve();
      });
    });
    await this.#writer.write(
      new VideoFrame(this.#canvas, { timestamp: this.#count * 1000 }),
    );
    await shown;
  }

  dispose() {
    void this.#writer.close().catch(() => {});
    this.#video.remove();
  }
}

/**
 * The canvases that components draw in. A page that is drawn into a canvas has those in it cut off by where they are, in
 * Chrome 159 at least, and videos as they should be.
 */
export class Canvases {
  // Held weakly, since a component may draw in a new one for every frame, and drop it.
  readonly #known = new Set<WeakRef<HTMLCanvasElement>>();
  readonly #standIns = new WeakMap<HTMLCanvasElement, StandIn | null>();
  readonly #except: HTMLCanvasElement;

  constructor(except: HTMLCanvasElement) {
    this.#except = except;
    this.watch(window);
  }

  /** Takes in each canvas of a page from when it is first drawn in. */
  watch(realm: Realm) {
    const { prototype } = realm.HTMLCanvasElement;
    const usual = prototype.getContext;
    const take = (canvas: HTMLCanvasElement) => {
      if (canvas !== this.#except && !this.#standIns.has(canvas)) {
        this.#standIns.set(canvas, null);
        this.#known.add(new WeakRef(canvas));
      }
    };
    prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      options?: object,
    ) {
      take(this);
      // What WebGL drew is gone once the page was on screen, unless it is told to keep it.
      const kept = kind.includes("webgl")
        ? { ...options, preserveDrawingBuffer: true }
        : options;
      return usual.call(this, kind, kept);
    } as typeof usual;
  }

  /** Resolves once all of them show what was drawn in them. */
  async show() {
    const showing: Promise<void>[] = [];
    for (const known of this.#known) {
      const canvas = known.deref();
      if (!canvas) {
        this.#known.delete(known);
        continue;
      }
      const there = this.#standIns.get(canvas);
      if (!canvas.isConnected) {
        // It may only be drawn from, or come back.
        there?.dispose();
        this.#standIns.set(canvas, null);
        continue;
      }
      const standIn = there ?? new StandIn(canvas);
      this.#standIns.set(canvas, standIn);
      showing.push(standIn.show());
    }
    await Promise.all(showing);
  }
}
