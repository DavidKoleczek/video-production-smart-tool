import { soundsOf, type Sounding, type Treatment } from "../timeline/sound.ts";
import type { Clock } from "./clock.ts";
import type { Kit } from "./kit.ts";
import { partOf, SoundFiles, type Playable } from "./sounds.ts";
import { Strip } from "./strip.ts";

// How far ahead sound is set up. Browsers let a page that is not shown run once a second.
const AHEAD_SECONDS = 1.5;
// How far ahead files are read.
const READ_SECONDS = 12;
// How long a browser has to start sound before playing goes on without it.
const START_MS = 300;

/** The nodes everything goes through. */
type Desk = {
  context: AudioContext;
  files: SoundFiles;
  /** Everything together, as the video has it. */
  mix: GainNode;
  /** After it, the person's own volume. */
  volume: GainNode;
  /** The left and the right of the mix. */
  meters: AnalyserNode[];
  /** Reused each frame when measuring output levels. */
  samples: Float32Array<ArrayBuffer>;
};

/** A stretch of a file as it is played. */
type Voice = { sounding: Sounding; playable: Playable };

/** A treatment, and those it goes on through. */
const wayOf = (treatment: Treatment): Treatment[] =>
  treatment.bus ? [treatment, ...wayOf(treatment.bus)] : [treatment];

/** Plays what is heard, by the clock it is given. */
export class Mixer {
  readonly #kit: Kit;
  readonly #voices = new Map<string, Voice>();
  /** What sounds go through, by the path of what it is for. */
  readonly #strips = new Map<string, Strip>();
  #desk: Desk | null = null;
  #volume = 1;
  /** How many seconds of the video play each second. */
  #rate = 1;
  #soundings: Sounding[] = [];
  #soundingPaths = new Set<string>();

  constructor(kit: Kit) {
    this.#kit = kit;
  }

  /**
   * The sound of the page, started, for playing at `rate`; null when the browser does not let it, as before a person did
   * anything.
   */
  async start(rate: number): Promise<AudioContext | null> {
    this.#rate = rate;
    const { context } = this.#open();
    if (context.state !== "running") {
      const refused = new Promise((resolve) => setTimeout(resolve, START_MS));
      await Promise.race([context.resume(), refused]);
    }
    return context.state === "running" ? context : null;
  }

  setVolume(volume: number) {
    this.#volume = volume;
    if (this.#desk) {
      const { context, volume: node } = this.#desk;
      node.gain.setTargetAtTime(volume, context.currentTime, 0.01);
    }
  }

  /** Takes in the document as it is now. What already plays goes on, with what changed about it. */
  update(sequence: string) {
    this.#soundings = soundsOf(this.#kit.document, sequence).filter(
      ({ asset }) => this.#kit.library.media(asset)?.hasAudio !== false,
    );
    this.#soundingPaths = new Set(this.#soundings.map(({ path }) => path));
    const now = new Map(this.#soundings.map((each) => [each.path, each]));
    for (const [path, voice] of this.#voices) {
      const sounding = now.get(path);
      if (sounding && isSameStretch(sounding, voice.sounding)) {
        voice.sounding = sounding;
      } else {
        this.#stop(path);
      }
    }
    const treatments = new Map(
      this.#soundings.flatMap(wayOf).map((each) => [each.path, each]),
    );
    for (const [path, strip] of [...this.#strips]) {
      const treatment = treatments.get(path);
      if (!treatment || !strip.update(treatment)) {
        this.#remove(path);
      }
    }
  }

  /** Reads the files heard from `time` on, and resolves once those heard right away are here. */
  async read(time: number): Promise<void> {
    const wanted = this.#soundings.filter(
      ({ start, end }) =>
        end > time && start < time + READ_SECONDS * this.#rate,
    );
    const used = new Set(wanted.flatMap(wayOf).map(({ path }) => path));
    for (const path of [...this.#strips.keys()]) {
      if (!used.has(path)) {
        this.#remove(path);
      }
    }
    const reading = wanted.map((sounding) => this.#ready(sounding));
    await Promise.all(
      reading.filter((_, index) => wanted[index].start < time + 0.5),
    );
  }

  /** Sets up what is heard up to a little after `time`. */
  advance(clock: Clock, time: number) {
    const { files } = this.#open();
    const until = time + AHEAD_SECONDS * this.#rate;
    for (const sounding of this.#soundings) {
      const { path, start, end } = sounding;
      if (start >= time + READ_SECONDS * this.#rate || end <= time) {
        continue;
      }
      const part = partOf(this.#kit.library, sounding, this.#rate);
      const strips = wayOf(sounding).map((each) => this.#strips.get(each.path));
      if (!files.has(part) || strips.includes(undefined)) {
        void this.#ready(sounding);
      } else if (
        start < until &&
        !this.#voices.has(path) &&
        strips.every((strip) => strip!.isReady)
      ) {
        const playable = files.playable(part);
        if (playable) {
          this.#begin(sounding, playable, clock, time);
        }
      }
    }
    for (const [path, voice] of this.#voices) {
      if (voice.sounding.end <= time) {
        this.#stop(path);
        this.#remove(path);
        continue;
      }
      const { sounding, playable } = voice;
      if (time >= sounding.start) {
        const { source, start, speed, loop } = sounding;
        const offset = source + (time - start) * speed;
        playable.follow?.(offset, speed * this.#rate, loop);
      }
    }
    const { currentTime } = this.#open().context;
    const when = (each: number) => Math.max(currentTime, clock.when(each));
    for (const [path, strip] of this.#strips) {
      const sounding = this.#voices.get(path)?.sounding;
      if (sounding) {
        strip.shape(Math.max(time, sounding.start), until, sounding.end, when);
      } else if (!this.#isOfSounding(path)) {
        strip.shape(time, until, Infinity, when);
      }
    }
  }

  /** The loudest sample of the last moment on the left and the right, before the person's own volume. */
  levels(): [number, number] {
    if (!this.#desk) {
      return [0, 0];
    }
    const { meters, samples } = this.#desk;
    const out: [number, number] = [0, 0];
    for (let side = 0; side < meters.length; side += 1) {
      meters[side].getFloatTimeDomainData(samples);
      let peak = 0;
      for (let index = 0; index < samples.length; index += 1) {
        const level = Math.abs(samples[index]);
        if (level > peak) {
          peak = level;
        }
      }
      out[side] = peak;
    }
    return out;
  }

  stop() {
    for (const path of [...this.#voices.keys()]) {
      this.#stop(path);
    }
    // What an effect still holds of the sound before is not for what is played next.
    for (const path of [...this.#strips.keys()]) {
      this.#remove(path);
    }
  }

  #open(): Desk {
    if (this.#desk) {
      return this.#desk;
    }
    const context = new AudioContext({ latencyHint: "interactive" });
    const mix = new GainNode(context, {
      channelCount: 2,
      channelCountMode: "explicit",
    });
    const volume = new GainNode(context, { gain: this.#volume });
    mix.connect(volume).connect(context.destination);
    const sides = new ChannelSplitterNode(context, { numberOfOutputs: 2 });
    mix.connect(sides);
    const meters = [0, 1].map((side) => {
      const meter = new AnalyserNode(context, { fftSize: 2048 });
      sides.connect(meter, side);
      return meter;
    });
    const files = new SoundFiles(context);
    const samples = new Float32Array(meters[0].fftSize);
    this.#desk = { context, files, mix, volume, meters, samples };
    return this.#desk;
  }

  /** Has all that a sound needs to be heard, and resolves once it is there. */
  async #ready(sounding: Sounding) {
    const strips = wayOf(sounding).map((each) =>
      this.#stripOf(each, sounding.start),
    );
    await Promise.all([
      this.#read(sounding),
      ...strips.map(({ ready }) => ready),
    ]);
  }

  #stripOf(treatment: Treatment, start: number): Strip {
    const there = this.#strips.get(treatment.path);
    if (there) {
      return there;
    }
    const { context, mix } = this.#open();
    const to = treatment.bus ? this.#stripOf(treatment.bus, start).input : mix;
    const strip = new Strip(this.#kit, context, treatment, to, start);
    this.#strips.set(treatment.path, strip);
    return strip;
  }

  #isOfSounding(path: string): boolean {
    return this.#soundingPaths.has(path);
  }

  /** Lets go of a strip, and with it of all that goes through it. */
  #remove(path: string) {
    const strip = this.#strips.get(path);
    if (!strip) {
      return;
    }
    this.#strips.delete(path);
    this.#stop(path);
    strip.dispose();
    for (const [from, { treatment }] of [...this.#strips]) {
      if (treatment.bus?.path === path) {
        this.#remove(from);
      }
    }
  }

  async #read(sounding: Sounding) {
    const { path } = sounding;
    const { library, problems } = this.#kit;
    const { files } = this.#open();
    const problem = await files.read(partOf(library, sounding, this.#rate));
    if (problem === null) {
      problems.clear(`${path}/fx:sound`);
    } else {
      problems.set(`${path}/fx:sound`, problem);
    }
  }

  #begin(sounding: Sounding, playable: Playable, clock: Clock, time: number) {
    const { context } = this.#open();
    playable.output.connect(this.#strips.get(sounding.path)!.input);
    this.#voices.set(sounding.path, { sounding, playable });
    // Joined on the way when it started before playing did, or when its file came late.
    const soon = context.currentTime + 0.02;
    const late = Math.max(0, soon - clock.when(sounding.start));
    const from = Math.max(time, sounding.start + late);
    playable.start(
      clock.when(from),
      sounding.source + (from - sounding.start) * sounding.speed,
      (sounding.end - from) * sounding.speed,
      sounding.loop,
    );
  }

  #stop(path: string) {
    const voice = this.#voices.get(path);
    if (voice) {
      this.#voices.delete(path);
      voice.playable.stop();
    }
  }
}

/** Whether two are the same part of the same file at the same time, however loud. */
function isSameStretch(a: Sounding, b: Sounding): boolean {
  return (
    a.asset === b.asset &&
    a.start === b.start &&
    a.end === b.end &&
    a.source === b.source &&
    a.speed === b.speed &&
    a.loop === b.loop
  );
}
