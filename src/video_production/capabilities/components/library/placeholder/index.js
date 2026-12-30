// One em is a thirtieth of the canvas's height.
const STYLES = `
  .shot { position: absolute; inset: 0; font-size: calc(var(--em) * 1px); line-height: 1.35 }
  .mark { position: absolute; width: 2em; height: 2em; border: 0 solid currentColor; opacity: 0.85 }
  .words { position: absolute; inset: 0 16%; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center }
  .label { font-size: 2.5em; font-weight: 600; letter-spacing: -0.025em; line-height: 1.1; text-wrap: balance }
  .description { font-size: 1.12em; margin-top: 0.85em; max-width: 34em; opacity: 0.72; text-wrap: balance; white-space: pre-line }
  .length { position: absolute; left: 5.4em; bottom: 1.8em; font: 500 0.78em "Geist Mono Variable", ui-monospace, monospace; opacity: 0.6 }
  .size { left: auto; right: 5.4em }
`;
const LINE = "0.09em";
const CORNERS = [
  ["top", "left"],
  ["top", "right"],
  ["bottom", "left"],
  ["bottom", "right"],
];

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="shot"><div class="words"><div class="label"></div><div class="description"></div></div><div class="length"></div><div class="length size"></div></div>`;
    const shot = root.querySelector(".shot");
    for (const [down, across] of CORNERS) {
      const mark = document.createElement("div");
      mark.className = "mark";
      mark.style[down] = "1.5em";
      mark.style[across] = "1.5em";
      mark.style[`border-${down}-width`] = LINE;
      mark.style[`border-${across}-width`] = LINE;
      shot.append(mark);
    }
    const [length, size] = shot.querySelectorAll(".length");
    return {
      shot,
      label: shot.querySelector(".label"),
      description: shot.querySelector(".description"),
      length,
      size,
    };
  },

  render({ t, duration, params, width, height }, { shot, label, description, length, size }) {
    shot.style.setProperty("--em", Math.min(height, width * 0.75) / 30);
    shot.style.background = params.background;
    shot.style.color = params.color;
    label.textContent = params.label;
    description.textContent = params.description;
    description.style.display = params.description.trim() === "" ? "none" : "block";
    const now = Math.min(duration, Math.max(0, t));
    // How far along it is, for judging whether the shot is given enough time.
    length.textContent = `${now.toFixed(1)} / ${duration.toFixed(1)} s`;
    size.textContent = `${width} x ${height}`;
  },
};
