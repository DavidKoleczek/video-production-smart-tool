import { paramsAt } from "../timeline/animate.ts";
import { evaluate, type Picture } from "../timeline/evaluate.ts";
import {
  frameAt,
  frameLength,
  lengthOf,
  onFrame,
  settled,
} from "../timeline/time.ts";
import { Clock } from "./clock.ts";
import { delay, nextFrame } from "./dom.ts";
import { VideoPool } from "./frames.ts";
import type { Kit } from "./kit.ts";
import { Library } from "./library.ts";
import { Mixer } from "./mixer.ts";
import { Problems } from "./problems.ts";
import type { Cue, FromStage, ToStage } from "./protocol.ts";
import { Scene } from "./scene.ts";

type Show = Extract<ToStage, { type: "show" }>;
type Play = Extract<ToStage, { type: "play" }>;

// How long before a clip is on screen it is made ready.
const NEAR_SECONDS = 2.5;
// How long a moment is waited for, once a newer one was asked for, before what is there of it is drawn.
const PATIENCE_MS = 100;
// Past this a person wonders whether anything happens.
const LOADING_MS = 180;
// How long playing waits for what is on screen and heard as it starts.
const START_MS = 1500;
// At rest for this long, there is time to get what comes next ready.
const REST_MS = 120;
// Minimum cadence for audio scheduling and meter reporting, avoiding 120Hz+ IPC overhead on high-refresh displays.
const AUDIO_TICK_MS = 32;
const LEVEL_TICK_MS = 32;

/** Draws a video at any moment, and plays it. */
export class Player {
  readonly #canvas: HTMLElement;
  readonly #tell: (message: FromStage) => void;
  readonly #kit: Kit;
  readonly #mixer: Mixer;
  #scene: Scene | null = null;
  #sequence = "";
  /** What everything drawn has to be made anew for. */
  #made = "";
  /** The moment on screen, or on its way there. */
  #time = 0;
  /** The moment to draw next; null when there is none newer. */
  #wanted: number | null = null;
  #isDrawing = false;
  /** Called when something else is wanted than what is being waited for. */
  #interrupt = () => {};
  #playing: Play | null = null;
  #raf = 0;
  #drawnFrame: number | null = null;
  #drawnWhole = false;
  #drawnSpeed = -1;
  #dirty = true;
  #lastAudioTickAt = 0;
  #lastLevelSentAt = 0;
  #lastLevelZero = true;
  #isLoading = false;
  #toldCues = "";

  constructor(canvas: HTMLElement, tell: (message: FromStage) => void) {
    this.#canvas = canvas;
    this.#tell = tell;
    this.#kit = {
      // `show` fills it in before anything is drawn from it.
      document: null as never,
      library: new Library(),
      problems: new Problems((problems) =>
        tell({ type: "problems", problems }),
      ),
      videos: new VideoPool(),
      playing: false,
    };
    this.#mixer = new Mixer(this.#kit);
    window.addEventListener("resize", () => {
      if (this.#scene) {
        this.#fit();
      }
    });
  }

  show(message: Show) {
    const { document, sequence, components, files, code, modified, media } =
      message;
    this.#kit.document = document;
    this.#kit.library.update(
      components,
      files,
      code,
      modified ?? {},
      media ?? {},
    );
    const { width, height, background } = document.canvas;
    const made = JSON.stringify([sequence, files, width, height, document.fps]);
    if (made !== this.#made) {
      this.#made = made;
      this.#sequence = sequence;
      this.#scene?.dispose();
      this.#scene = new Scene(this.#kit, this.#canvas);
      this.#canvas.style.width = `${width}px`;
      this.#canvas.style.height = `${height}px`;
      this.#fit();
    }
    this.#dirty = true;
    this.#canvas.style.background = background;
    this.#mixer.update(sequence);
    if (!this.#playing) {
      this.#want(this.#wanted ?? this.#time);
    }
    void this.#tellCues();
  }

  seek(time: number) {
    this.#stop();
    this.#want(time);
  }

  pause() {
    if (this.#playing) {
      this.#stop();
      this.#want(this.#time);
    }
  }

  setVolume(volume: number) {
    this.#mixer.setVolume(volume);
  }

  play(play: Play) {
    this.#stop();
    this.#wanted = null;
    this.#playing = play;
    this.#interrupt();
    void this.#playFrom(play, play.from);
  }

  get #length(): number {
    return lengthOf(this.#kit.document.sequences[this.#sequence]);
  }

  /** What is on screen at `time`. At the very end that is the last frame, rather than nothing. */
  #pictureAt(time: number): Picture {
    const { document } = this.#kit;
    const { fps } = document;
    const isEnd = frameAt(time, fps) === frameAt(this.#length, fps);
    const at = isEnd ? time - frameLength(fps) : time;
    return evaluate(document, this.#sequence, at, NEAR_SECONDS);
  }

  // region: Still

  #want(time: number) {
    this.#wanted = time;
    this.#interrupt();
    if (!this.#isDrawing && this.#scene) {
      void this.#drawWanted();
    }
  }

  /** Draws the newest moment asked for until there is none newer, passing over those it has no time for. */
  async #drawWanted() {
    this.#isDrawing = true;
    try {
      while (this.#wanted !== null) {
        this.#time = this.#wanted;
        this.#wanted = null;
        await this.#drawStill(this.#time);
      }
    } finally {
      this.#isDrawing = false;
    }
  }

  async #drawStill(time: number) {
    const scene = this.#scene!;
    const isSame = () => !this.#playing && scene === this.#scene;
    const isNewest = () => this.#wanted === null && isSame();
    const picture = this.#pictureAt(time);
    const waiting = scene.prepare(picture);
    if (waiting.length > 0) {
      await this.#unlessNewer(Promise.all(waiting));
      if (!isSame()) {
        return;
      }
    }
    const { isWhole, drawing } = scene.draw(picture, 0, 0);
    if (drawing.length > 0) {
      await this.#unlessNewer(Promise.all(drawing));
    }
    // A letter outside the fonts' first part has its own file, read once it is drawn, and is then another width.
    if (document.fonts.status === "loading" && isNewest()) {
      await this.#unlessNewer(document.fonts.ready);
      if (isNewest()) {
        scene.draw(picture, 0, 0);
      }
    }
    if (!isNewest()) {
      // Drawing more often than the screen does is lost work.
      await nextFrame();
      return;
    }
    this.#kit.problems.tell();
    if (isWhole) {
      this.#tell({ type: "drawn", time, boxes: scene.boxes(picture) });
    }
    void this.#getNextReady(scene, picture);
  }

  /** Waits for `ready`, or until something newer is wanted and this has had its time. */
  async #unlessNewer(ready: Promise<unknown>) {
    const late = setTimeout(() => this.#setLoading(true), LOADING_MS);
    const patience = delay(PATIENCE_MS);
    const newer = new Promise<void>((resolve) => {
      this.#interrupt = () =>
        void (this.#playing ? Promise.resolve() : patience).then(resolve);
    });
    if (this.#wanted !== null || this.#playing) {
      this.#interrupt();
    }
    await Promise.race([ready.then(() => this.#setLoading(false)), newer]);
    clearTimeout(late);
    this.#interrupt = () => {};
  }

  /** At rest, has what comes next mounted and its sound read, so playing starts and cuts without a wait. */
  async #getNextReady(scene: Scene, picture: Picture) {
    await delay(REST_MS);
    if (this.#isDrawing || this.#playing || scene !== this.#scene) {
      return;
    }
    scene.tidy(picture, 1);
    await this.#mixer.read(picture.time);
    this.#kit.problems.tell();
  }

  // region: Playing

  async #playFrom(play: Play, from: number) {
    const isHeard = play.rate > 0 && !play.silent;
    const context = isHeard ? await this.#mixer.start(play.rate) : null;
    if (this.#playing !== play || !this.#scene) {
      return;
    }
    this.#kit.playing = true;
    this.#drawnFrame = null;
    this.#drawnWhole = false;
    this.#drawnSpeed = -1;
    this.#dirty = true;
    this.#lastAudioTickAt = 0;
    this.#lastLevelSentAt = 0;
    this.#lastLevelZero = true;
    const late = setTimeout(() => this.#setLoading(true), LOADING_MS);
    const ready = this.#scene.prepare(this.#pictureAt(from));
    if (context) {
      ready.push(this.#mixer.read(from));
    }
    await Promise.race([Promise.all(ready), delay(START_MS)]);
    clearTimeout(late);
    this.#setLoading(false);
    if (this.#playing === play) {
      this.#advance(
        play,
        new Clock(context, from, play.rate),
        context !== null,
      );
    }
  }

  /** One frame of the screen while it plays. */
  #advance(play: Play, clock: Clock, isHeard: boolean) {
    this.#raf = 0;
    if (this.#playing !== play || !this.#scene) {
      return;
    }
    const { rate, until, loop } = play;
    const { time } = clock;
    const { document } = this.#kit;
    const { fps } = document;
    const first = loop?.from ?? (rate < 0 ? (until ?? 0) : 0);
    const last = loop?.to ?? (rate > 0 ? until : null) ?? this.#length;
    if (rate > 0 ? time >= last : time <= first) {
      this.#mixer.stop();
      if (loop && last > first) {
        void this.#playFrom(play, rate > 0 ? first : last);
      } else if (rate > 0) {
        // The frame that starts at `until` is already of what comes after it.
        this.#end(until === null ? last : last - frameLength(fps));
      } else {
        this.#end(first);
      }
      return;
    }
    const isEnd = frameAt(time, fps) === frameAt(last, fps);
    const at = isEnd ? time - frameLength(fps) : time;
    const frame = Math.max(0, frameAt(at, fps));
    // Until the clock starts everything stays on the first frame, or a video would be ahead from then on.
    const speed = clock.isRunning ? rate : 0;
    const needsDraw =
      this.#dirty ||
      !this.#drawnWhole ||
      frame !== this.#drawnFrame ||
      speed !== this.#drawnSpeed;
    if (needsDraw) {
      const picture = evaluate(document, this.#sequence, at, NEAR_SECONDS);
      this.#scene.prepare(picture, true);
      const { isWhole } = this.#scene.draw(picture, speed, time - picture.time);
      this.#scene.tidy(picture, Math.sign(rate));
      this.#drawnFrame = frame;
      this.#drawnWhole = isWhole;
      this.#drawnSpeed = speed;
      this.#dirty = false;
      if (picture.time !== this.#time) {
        this.#time = picture.time;
        this.#tell({ type: "time", time: picture.time, playing: true });
      }
      this.#kit.problems.tell();
    }
    const wallNow = performance.now();
    if (
      isHeard &&
      (needsDraw || wallNow - this.#lastAudioTickAt >= AUDIO_TICK_MS)
    ) {
      this.#lastAudioTickAt = wallNow;
      this.#mixer.advance(clock, time);
      if (wallNow - this.#lastLevelSentAt >= LEVEL_TICK_MS) {
        this.#lastLevelSentAt = wallNow;
        const [left, right] = this.#mixer.levels();
        const isZero = left === 0 && right === 0;
        if (!isZero || !this.#lastLevelZero) {
          this.#lastLevelZero = isZero;
          this.#tell({ type: "levels", left, right });
        }
      }
    }
    this.#raf = requestAnimationFrame(() =>
      this.#advance(play, clock, isHeard),
    );
  }

  #end(time: number) {
    const at = onFrame(time, this.#kit.document.fps);
    this.#stop();
    this.#tell({ type: "time", time: at, playing: false });
    this.#want(at);
  }

  #stop() {
    if (this.#raf !== 0) {
      cancelAnimationFrame(this.#raf);
      this.#raf = 0;
    }
    if (this.#playing) {
      this.#playing = null;
      this.#kit.playing = false;
      this.#drawnFrame = null;
      this.#drawnWhole = false;
      this.#drawnSpeed = -1;
      this.#lastLevelZero = true;
      this.#mixer.stop();
      this.#scene?.rest();
      this.#tell({ type: "levels", left: 0, right: 0 });
    }
  }

  // region: The rest

  /** The canvas as large as fits the window, scaled as a whole so nothing in it is laid out anew. */
  #fit() {
    const { width, height } = this.#kit.document.canvas;
    const { innerWidth, innerHeight } = window;
    const scale = Math.min(innerWidth / width, innerHeight / height);
    const x = (innerWidth - width * scale) / 2;
    const y = (innerHeight - height * scale) / 2;
    this.#canvas.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }

  #setLoading(isLoading: boolean) {
    if (isLoading !== this.#isLoading) {
      this.#isLoading = isLoading;
      this.#tell({ type: "loading", loading: isLoading });
    }
  }

  /** Tells the moments the components of the sequence say matter in them. */
  async #tellCues() {
    const { document } = this.#kit;
    const { clips = {} } = document.sequences[this.#sequence] ?? {};
    const found = await Promise.all(
      Object.keys(clips).map((id) => this.#cuesOf(id, clips[id])),
    );
    const cues = found.flat();
    const told = JSON.stringify(cues);
    // Not when a newer document came meanwhile, which tells its own.
    if (document === this.#kit.document && told !== this.#toldCues) {
      this.#toldCues = told;
      this.#tell({ type: "cues", cues });
    }
  }

  async #cuesOf(
    clip: string,
    {
      content,
      duration,
      enabled,
    }: Kit["document"]["sequences"][string]["clips"][string],
  ): Promise<Cue[]> {
    const { library } = this.#kit;
    if (content.type !== "generated" || !enabled) {
      return [];
    }
    const component = library.find(content.component);
    if (component?.runtime !== "module" || component.problem !== null) {
      return [];
    }
    try {
      const module = await library.load(content.component);
      const start = settled(-content.source_in);
      const params = paramsAt(component.params, content.params, start);
      const cues = module.cues?.(params, content.length ?? duration) ?? [];
      return cues
        .map(({ id, label, at }) => ({
          clip,
          id,
          label,
          at: settled(at + start),
        }))
        .filter(({ at }) => at >= 0 && at <= duration);
    } catch {
      // What is wrong with it is told when it is drawn.
      return [];
    }
  }
}
