const SVG = "http://www.w3.org/2000/svg";
// How bright each channel looks (Rec. 709).
const LUMA = [0.2126, 0.7152, 0.0722];
let made = 0;

const times = (a, b) =>
  [0, 1, 2].map((row) =>
    [0, 1, 2].map((column) => [0, 1, 2].reduce((sum, each) => sum + a[row][each] * b[each][column], 0)),
  );

const saturated = (amount) =>
  [0, 1, 2].map((row) => LUMA.map((luma, column) => luma * (1 - amount) + (row === column ? amount : 0)));

/** The matrix of the SVG standard's `hueRotate`, which keeps how bright a color looks. */
function turned(degrees) {
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  return [
    [0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928],
    [0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283],
    [0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072],
  ];
}

/** How much more or less of each channel's light there is, without the whole getting brighter or darker. */
function balance(temperature, tint) {
  const gains = [2 ** (temperature * 0.5), 2 ** (-tint * 0.35), 2 ** (-temperature * 0.6)];
  const luma = gains.reduce((sum, gain, index) => sum + gain * LUMA[index], 0);
  return gains.map((gain) => gain / luma);
}

export default {
  setup({ element, overlay }) {
    made += 1;
    const id = `color-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    // What a lens or a lamp does is done to light, and the rest to how it looks.
    svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feColorMatrix color-interpolation-filters="linearRGB" /><feColorMatrix color-interpolation-filters="sRGB" /></filter>`;
    overlay.append(svg);
    const [light, look] = svg.querySelectorAll("feColorMatrix");
    return { element, id, light, look, lastLight: "", lastLook: "", lastFilter: "" };
  },

  render({ params }, state) {
    const { element, id, light, look } = state;
    const { exposure, contrast, saturation, temperature, tint, hue } = params;
    if ([exposure, contrast, saturation, temperature, tint, hue].every((value) => value === 0)) {
      if (state.lastFilter !== "none") {
        state.lastFilter = "none";
        element.style.filter = "none";
      }
      return;
    }
    const [red, green, blue] = balance(temperature / 100, tint / 100).map((gain) => gain * 2 ** exposure);
    const lightValues = `${red} 0 0 0 0 0 ${green} 0 0 0 0 0 ${blue} 0 0 0 0 0 1 0`;
    if (lightValues !== state.lastLight) {
      state.lastLight = lightValues;
      light.setAttribute("values", lightValues);
    }
    const steeper = Math.max(0, 1 + contrast / 100);
    const matrix = times(turned(hue), saturated(1 + saturation / 100));
    const rows = matrix.map((row) => `${row.map((each) => each * steeper).join(" ")} 0 ${0.5 * (1 - steeper)}`);
    const lookValues = `${rows.join(" ")} 0 0 0 1 0`;
    if (lookValues !== state.lastLook) {
      state.lastLook = lookValues;
      look.setAttribute("values", lookValues);
    }
    const filter = `url(#${id})`;
    if (filter !== state.lastFilter) {
      state.lastFilter = filter;
      element.style.filter = filter;
    }
  },
};
