// How long after it is started it runs, so sound can be set up to start with it.
const LEAD_SECONDS = 0.08;
// How long the audio clock may stay completely frozen before playback falls back to the page clock.
const AUDIO_STALL_SECONDS = 0.4;

/**
 * What playing goes by: the sound as it is heard, since an ear notices what an eye forgives. Without sound, the page's
 * own clock.
 */
export class Clock {
  readonly #sound: AudioContext | null;
  readonly #from: number;
  readonly #rate: number;
  /** When it starts, by the clock it goes by. */
  readonly #start: number;
  #latest = 0;
  #lastAudioTime: number;
  #lastAudioWall: number;
  /** Activated if the AudioContext suspends or stalls mid-playback so the preview does not freeze. */
  #fallback: { wallStart: number; latestAtFallback: number } | null = null;

  constructor(sound: AudioContext | null, from: number, rate: number) {
    this.#sound = sound;
    this.#from = from;
    this.#rate = rate;
    this.#start = this.#now() + LEAD_SECONDS;
    this.#lastAudioTime = sound?.currentTime ?? 0;
    this.#lastAudioWall = performance.now() / 1000;
  }

  /** Where in the video it is, in seconds. */
  get time(): number {
    // Kept from going back by what the sound's own report of itself varies by.
    this.#latest = Math.max(this.#latest, this.#elapsed());
    return this.#from + this.#latest * this.#rate;
  }

  /** Whether it started, rather than being about to. */
  get isRunning(): boolean {
    return this.#elapsed() >= 0;
  }

  /** When the sound's own clock is at `time` of the video. */
  when(time: number): number {
    return this.#start + (time - this.#from) / this.#rate;
  }

  #now(): number {
    return this.#sound?.currentTime ?? performance.now() / 1000;
  }

  #elapsed(): number {
    const wall = performance.now() / 1000;
    if (this.#fallback) {
      return (
        this.#fallback.latestAtFallback + (wall - this.#fallback.wallStart)
      );
    }
    if (!this.#sound) {
      return wall - this.#start;
    }
    const now = this.#sound.currentTime;
    if (now !== this.#lastAudioTime) {
      this.#lastAudioTime = now;
      this.#lastAudioWall = wall;
    } else if (
      this.#sound.state !== "running" ||
      wall - this.#lastAudioWall > AUDIO_STALL_SECONDS
    ) {
      this.#fallback = { wallStart: wall, latestAtFallback: this.#latest };
      return this.#latest;
    }
    return this.#heard(now) - this.#start;
  }

  /** What comes out of the speakers now, which is behind what was put in by what the hardware takes. */
  #heard(now: number): number {
    const { contextTime, performanceTime } = this.#sound!.getOutputTimestamp();
    if (!contextTime || !performanceTime) {
      return now;
    }
    const heard = contextTime + (performance.now() - performanceTime) / 1000;
    return Math.min(now, Math.max(now - 0.5, heard));
  }
}
