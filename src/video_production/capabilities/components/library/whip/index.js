const WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
// The most it smears, as a part of the canvas. More, and nothing is left to see of either picture.
const MOST_SMEAR = 0.07;

const SVG = "http://www.w3.org/2000/svg";
let made = 0;

/** Off at once, nearly all of the way in the middle, and a soft landing. */
const fling = (p) => (p < 0.5 ? 16 * p ** 5 : 1 - 16 * (1 - p) ** 5);

export default {
  setup({ from, to, overlay }) {
    made += 1;
    const id = `whip-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.innerHTML = `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur /></filter>`;
    overlay.append(svg);
    return { from, to, id, smear: svg.querySelector("feGaussianBlur") };
  },

  render({ progress, params, duration, fps, width, height }, state) {
    const { from, to, id, smear } = state;
    const [x, y] = WAYS[params.direction];
    const gone = fling(progress);
    // How far it goes in one frame, which is what a camera would smear.
    const step = 1 / Math.max(2, duration * fps);
    const moved = fling(Math.min(1, progress + step / 2)) - fling(Math.max(0, progress - step / 2));
    const blur = Math.min(MOST_SMEAR, moved * 0.3);
    smear.setAttribute("stdDeviation", `${Math.abs(x) * blur * width} ${Math.abs(y) * blur * height}`);
    const filter = blur > 0.0005 ? `url(#${id})` : "none";
    if (from) {
      from.style.transform = `translate(${x * gone * 100}%, ${y * gone * 100}%)`;
      from.style.filter = filter;
    }
    if (to) {
      to.style.transform = `translate(${x * (gone - 1) * 100}%, ${y * (gone - 1) * 100}%)`;
      to.style.filter = filter;
      // The two smeared edges that meet add up to one picture again.
      to.style.mixBlendMode = "plus-lighter";
    }
  },
};
