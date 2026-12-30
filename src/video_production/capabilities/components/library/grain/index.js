const SVG = "http://www.w3.org/2000/svg";
let made = 0;

export default {
  setup({ element, overlay, seed }) {
    made += 1;
    const id = `grain-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    // Gray noise laid over what is there, which leaves black and white alone as film does, and cut to its shape.
    svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" numOctaves="2" stitchTiles="noStitch" /><feColorMatrix /><feBlend in2="SourceGraphic" mode="overlay" /><feComposite in2="SourceGraphic" operator="in" /></filter>`;
    overlay.append(svg);
    element.style.filter = `url(#${id})`;
    return {
      seed: seed % 9973,
      noise: svg.querySelector("feTurbulence"),
      levels: svg.querySelector("feColorMatrix"),
      lastFrequency: "",
      lastSeed: -1,
      lastValues: "",
    };
  },

  render({ t, params }, state) {
    const { seed, noise, levels } = state;
    const frequency = String(0.62 / params.size);
    if (frequency !== state.lastFrequency) {
      state.lastFrequency = frequency;
      noise.setAttribute("baseFrequency", frequency);
    }
    // A new seed is new noise, so the same moment always has the same.
    const nextSeed = seed + ((Math.floor(t * params.rate + 1e-4) * 37) % 9973);
    if (nextSeed !== state.lastSeed) {
      state.lastSeed = nextSeed;
      noise.setAttribute("seed", nextSeed);
    }
    const depth = (params.amount / 100) * 1.7;
    const middle = 0.5 - depth / 2;
    const row = `${depth * 0.6} ${depth * 0.4} 0 0 ${middle}`;
    const values = `${row} ${row} ${row} 0 0 0 0 1`;
    if (values !== state.lastValues) {
      state.lastValues = values;
      levels.setAttribute("values", values);
    }
  },
};
