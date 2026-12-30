// How far ahead it hears, which is by how much it holds the sound back. It is down in time for a peak without a click.
const AHEAD_SECONDS = 0.003;

class Limiter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "ceiling", defaultValue: -1, minValue: -40, maxValue: 0, automationRate: "k-rate" },
      { name: "release", defaultValue: 80, minValue: 1, maxValue: 5000, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    this.length = Math.max(1, Math.round(AHEAD_SECONDS * sampleRate));
    this.held = [new Float32Array(this.length), new Float32Array(this.length)];
    // The gain each sample held back asks for, and the last ones let through, whose average is what is heard.
    this.asked = new Float32Array(this.length).fill(1);
    this.eased = new Float32Array(this.length).fill(1);
    this.sum = this.length;
    this.gain = 1;
    this.at = 0;
  }

  process([input], [output], { ceiling, release }) {
    const most = 10 ** (ceiling[0] / 20);
    const back = 1 - Math.exp(-1000 / (release[0] * sampleRate));
    const { held, asked, eased, length } = this;
    for (let index = 0; index < output[0].length; index += 1) {
      const { at } = this;
      const left = input[0]?.[index] ?? 0;
      const right = input[1]?.[index] ?? left;
      asked[at] = Math.min(1, most / Math.max(Math.abs(left), Math.abs(right), 1e-9));
      let lowest = 1;
      for (let each = 0; each < length; each += 1) {
        lowest = asked[each] < lowest ? asked[each] : lowest;
      }
      this.gain = Math.min(lowest, this.gain + (1 - this.gain) * back);
      this.sum += this.gain - eased[at];
      eased[at] = this.gain;
      const gain = this.sum / length;
      const next = (at + 1) % length;
      output[0][index] = held[0][next] * gain;
      output[1][index] = held[1][next] * gain;
      held[0][at] = left;
      held[1][at] = right;
      this.at = next;
    }
    return true;
  }
}

try {
  registerProcessor("builtin-limiter", Limiter);
} catch {
  // It is there from before, and a name is taken for as long as the page is open.
}
