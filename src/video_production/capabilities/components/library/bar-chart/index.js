const FONTS = {
  geist: '"Geist Variable", system-ui, sans-serif',
  mono: '"Geist Mono Variable", ui-monospace, monospace',
  humanist: 'Optima, Candara, "Gill Sans", "Noto Sans", sans-serif',
  condensed: 'Bahnschrift, "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
  book: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif',
  contrast: 'Didot, "Bodoni MT", "Playfair Display", "Noto Serif Display", serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif',
};

// One em is a thirtieth of the canvas's height.
const STYLES = `
  .chart { position: absolute; inset: 13% 12%; display: flex; flex-direction: column; font-size: calc(var(--em) * 1px); line-height: 1.2 }
  .title { font-size: 1.7em; font-weight: 600; letter-spacing: -0.02em; margin-bottom: 1.3em; text-wrap: balance }
  .bars { flex: 1; min-height: 0; display: flex; gap: 1.1em }
  .item { flex: 1; min-width: 0; display: flex; justify-content: flex-end; gap: 0.5em }
  .value { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap }
  .label { opacity: 0.7; white-space: nowrap }
  .stands .label { opacity: 1 }
  .columns .item { flex-direction: column; align-items: center }
  .columns .track { flex: 1; min-height: 0; width: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 0.4em }
  .columns .bar { width: 100% }
  .rows { flex-direction: column; gap: 0.8em }
  .rows .item { flex-direction: row; align-items: center }
  .rows .label { width: 7em; order: -1; overflow: hidden; text-overflow: ellipsis; text-align: right }
  .rows .track { flex: 1; min-width: 0; height: 100%; display: flex; flex-direction: row-reverse; justify-content: flex-end; align-items: center; gap: 0.5em }
  .rows .bar { height: 78%; max-height: 3em }
`;
// What a bar leaves of its track for its value.
const ROOM = { columns: "1.7em", rows: "4.5em" };

const clamp = (value) => Math.min(1, Math.max(0, value));
const land = (p) => 1 - (1 - p) ** 4;

/** The data as labels and values, from a list of either, or from an object of values by label. */
function read(data) {
  const list = Array.isArray(data) ? data : Object.entries(data ?? {}).map(([label, value]) => ({ label, value }));
  return list.map((each, index) => {
    const { label = `${index + 1}`, value } = typeof each === "object" && each !== null ? each : { value: each };
    if (typeof value !== "number") {
      throw new Error(`The data is a list of {"label", "value"}, and item ${index + 1} has no number for its value.`);
    }
    return { label: String(label), value };
  });
}

/** As many decimals as the value itself has, so a count on its way there does not flicker between forms. */
const decimalsOf = (value) => Math.min(3, (String(value).split(".")[1] ?? "").length);

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="chart"><div class="title"></div><div class="bars"></div></div>`;
    const find = (name) => root.querySelector(`.${name}`);
    return { chart: find("chart"), title: find("title"), bars: find("bars"), made: null, items: [] };
  },

  render({ t, duration, params, height }, state) {
    const { chart, title, bars } = state;
    const data = read(params.data);
    const made = JSON.stringify([data.length, params.layout]);
    if (state.made !== made) {
      state.made = made;
      bars.className = `bars ${params.layout}`;
      state.items = data.map(() => {
        const item = document.createElement("div");
        item.className = "item";
        item.innerHTML = `<div class="track"><div class="value"></div><div class="bar"></div></div><div class="label"></div>`;
        const [value, bar] = item.firstElementChild.children;
        return { item, value, bar, label: item.lastElementChild };
      });
      bars.replaceChildren(...state.items.map(({ item }) => item));
    }
    chart.style.setProperty("--em", height / 30);
    chart.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    chart.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    chart.style.color = params.color;
    title.textContent = params.title;
    title.style.display = params.title === "" ? "none" : "block";
    title.style.opacity = land(clamp(t / 0.4));

    const most = Math.max(...data.map(({ value }) => value), 0) || 1;
    const grow = Math.max(0.01, Math.min(params.grow, duration * 0.7));
    const step = data.length > 1 ? (grow * 0.45) / (data.length - 1) : 0;
    const isUpright = params.layout === "columns";
    data.forEach(({ label, value }, index) => {
      const { item, value: number, bar, label: name } = state.items[index];
      const there = land(clamp((t - 0.1 - index * step) / (grow * 0.55)));
      const isAccent = label === params.highlight;
      const decimals = decimalsOf(value);
      item.classList.toggle("stands", isAccent);
      bar.style.background = isAccent ? params.accent : params.bar;
      const long = `calc((100% - ${ROOM[params.layout]}) * ${(Math.max(0, value) / most) * there})`;
      bar.style[isUpright ? "height" : "width"] = long;
      bar.style[isUpright ? "width" : "height"] = "";
      number.textContent = `${(value * there).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${params.suffix}`;
      number.style.opacity = clamp(there * 3);
      name.textContent = label;
    });
  },

  cues: ({ grow }, duration) => [
    { id: "grown", at: Math.min(0.1 + Math.min(grow, duration * 0.7) * 0.85, duration), label: "Grown" },
  ],

  bounds: ({ chart }) => chart,
};
