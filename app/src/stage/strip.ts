import type { AppliedEffect } from "../connection/api.gen.ts";
import { isAnimated, paramsAt, valueAt } from "../timeline/animate.ts";
import type { Treatment } from "../timeline/sound.ts";
import type { SoundState } from "./contract.ts";
import { describe } from "./dom.ts";
import type { Kit } from "./kit.ts";
import { seeded, seedOf } from "./random.ts";

// How often what changes gets a new value, with a straight line between them.
const STEP_SECONDS = 0.01;

/** Something of the sound that is set by the time. */
type Lane = {
  param: AudioParam;
  at: (time: number) => number;
  isStill: boolean;
  lastValue: number;
  heldAt: number | null;
};

// Smaller gain/parameter changes between adjacent 10ms steps are skipped so constant segments emit no ramp spam.
const LANE_EPSILON = 1e-5;

/** An effect at work on a sound. */
type Unit = { effect: AppliedEffect; state: SoundState; dispose: () => void };

/** What one sound goes through, or several that came together: its effects, its gain, and where it is. */
export class Strip {
  /** Resolves once its effects work, or never will. */
  readonly ready: Promise<void>;
  isReady = false;
  treatment: Treatment;
  // Two channels from here on, or a sound of one would be made quieter as it is put in the middle.
  readonly input: GainNode;
  readonly #kit: Kit;
  readonly #context: BaseAudioContext;
  readonly #gain: GainNode;
  readonly #pan: StereoPannerNode;
  #units: Unit[] = [];
  #builtLanes: Lane[] | null = null;
  #isGone = false;
  /** Up to where it is set up, in the seconds of the video; null before any of it is. */
  #until: number | null = null;

  constructor(
    kit: Kit,
    context: BaseAudioContext,
    treatment: Treatment,
    to: AudioNode,
    start: number,
  ) {
    this.#kit = kit;
    this.#context = context;
    this.treatment = treatment;
    this.input = new GainNode(context, {
      channelCount: 2,
      channelCountMode: "explicit",
    });
    this.#gain = new GainNode(context, { gain: 0 });
    this.#pan = new StereoPannerNode(context);
    this.#gain.connect(this.#pan).connect(to);
    this.ready = this.#setUp(start);
  }

  /** Takes in how it is treated now. False when that takes a strip made anew. */
  update(treatment: Treatment): boolean {
    const effects = this.#heard(treatment.effects);
    const before = this.#heard(this.treatment.effects);
    if (
      !this.isReady ||
      treatment.bus?.path !== this.treatment.bus?.path ||
      effects.length !== before.length ||
      effects.some((effect, index) => !this.#takes(before[index], effect))
    ) {
      return false;
    }
    this.treatment = treatment;
    for (const unit of this.#units) {
      unit.effect = effects.find(({ id }) => id === unit.effect.id)!;
    }
    this.#builtLanes = null;
    this.#until = null;
    return true;
  }

  /** Sets everything up to `until`, from wherever that was left off, and with nothing heard after `end`. */
  shape(
    from: number,
    until: number,
    end: number,
    when: (time: number) => number,
  ) {
    const lanes = this.#lanes();
    const start = this.#until ?? from;
    if (this.#until === null) {
      for (const lane of lanes) {
        const value = lane.at(start);
        lane.param.cancelScheduledValues(0);
        lane.param.setValueAtTime(value, when(start));
        lane.lastValue = value;
        lane.heldAt = null;
      }
    }
    const last = Math.min(until, end);
    let time = start;
    while (time < last) {
      time = Math.min(last, time + STEP_SECONDS);
      for (const lane of lanes) {
        if (lane.isStill) {
          continue;
        }
        const value = lane.at(time);
        if (Math.abs(value - lane.lastValue) > LANE_EPSILON) {
          if (lane.heldAt !== null) {
            lane.param.setValueAtTime(lane.lastValue, when(lane.heldAt));
            lane.heldAt = null;
          }
          lane.param.linearRampToValueAtTime(value, when(time));
          lane.lastValue = value;
        } else {
          lane.heldAt = time;
        }
      }
      if (time === end) {
        this.#gain.gain.setValueAtTime(0, when(time));
      }
    }
    this.#until = time;
  }

  dispose() {
    this.#isGone = true;
    this.input.disconnect();
    this.#pan.disconnect();
    for (const { dispose } of this.#units) {
      dispose();
    }
    for (const { id } of this.#heard(this.treatment.effects)) {
      this.#kit.problems.clear(`${this.treatment.path}/fx:${id}`);
    }
  }

  /** Those of the effects that are for sound. */
  #heard(effects: AppliedEffect[]): AppliedEffect[] {
    return effects.filter(
      ({ component }) => this.#kit.library.find(component)?.medium === "sound",
    );
  }

  /** Whether the effect that is there can go on as `next`. */
  #takes(before: AppliedEffect, next: AppliedEffect): boolean {
    const unit = this.#units.find(({ effect }) => effect.id === before.id);
    const { library } = this.#kit;
    if (
      before.id !== next.id ||
      library.keyOf(before.component) !== library.keyOf(next.component)
    ) {
      return false;
    }
    const names = new Set([
      ...Object.keys(before.params),
      ...Object.keys(next.params),
    ]);
    return [...names].every(
      (name) =>
        (unit && name in (unit.state.controls ?? {})) ||
        JSON.stringify(before.params[name]) ===
          JSON.stringify(next.params[name]),
    );
  }

  #lanes(): Lane[] {
    if (this.#builtLanes) {
      return this.#builtLanes;
    }
    const { gainAt, panAt, clockAt } = this.treatment;
    this.#builtLanes = [
      {
        param: this.#gain.gain,
        at: gainAt,
        isStill: false,
        lastValue: 0,
        heldAt: null,
      },
      {
        param: this.#pan.pan,
        at: panAt,
        isStill: false,
        lastValue: 0,
        heldAt: null,
      },
      ...this.#units.flatMap(({ effect, state }) => {
        const declared = this.#kit.library.find(effect.component)?.params ?? [];
        return Object.entries(state.controls ?? {}).map(([name, param]) => {
          const usual = declared.find(({ id }) => id === name)?.default ?? 0;
          const value = effect.params[name] ?? usual;
          return {
            param,
            at: (time: number) => Number(valueAt(value, clockAt(time))),
            isStill: !isAnimated(value),
            lastValue: 0,
            heldAt: null,
          };
        });
      }),
    ];
    return this.#builtLanes;
  }

  async #setUp(start: number) {
    const { path, effects, clockAt } = this.treatment;
    const { library, problems, document } = this.#kit;
    let last: AudioNode = this.input;
    for (const effect of this.#heard(effects)) {
      try {
        const { component, params } = effect;
        const problem = library.problemWith(component, "effect");
        if (problem !== null) {
          throw new Error(problem);
        }
        const module = await library.load(component);
        const seed = seedOf(`${path}/fx:${effect.id}`);
        const declared = library.find(component)?.params ?? [];
        const state = (await module.setup!({
          audio: this.#context,
          width: document.canvas.width,
          height: document.canvas.height,
          fps: document.fps,
          seed,
          random: seeded(seed),
          params: paramsAt(declared, params, clockAt(start)),
          asset: (file: string) => library.asset(file),
          component: (file: string) => library.file(component, file),
        })) as SoundState;
        const dispose = () => {
          state.output.disconnect();
          module.dispose?.(state);
        };
        if (this.#isGone) {
          dispose();
          return;
        }
        last.connect(state.input);
        last = state.output;
        this.#units.push({ effect, state, dispose });
      } catch (cause) {
        // Heard as it is without the effect.
        problems.set(`${path}/fx:${effect.id}`, describe(cause));
      }
    }
    if (!this.#isGone) {
      last.connect(this.#gain);
      this.#builtLanes = null;
      this.isReady = true;
    }
  }
}
