/** One dark line out of `period`, soft at its edges, as many times as fit. */
function lines(period, offset, dark, clear) {
  const at = (part) => `${offset + part * period}px`;
  return `repeating-linear-gradient(180deg, ${clear} ${at(0)}, ${clear} ${at(0.35)}, ${dark} ${at(0.55)}, ${dark} ${at(0.8)}, ${clear} ${at(1)})`;
}

export default {
  setup({ element, overlay }) {
    const screen = document.createElement("div");
    screen.style.position = "absolute";
    overlay.append(screen);
    return { element, screen };
  },

  render({ t, params, height, box }, { element, screen }) {
    const period = Math.max(2, (params.size / 100) * height);
    const offset = ((((t * params.roll) % 1) + 1) % 1) * period;
    const amount = params.amount / 100;
    const alpha = (value) => `rgb(0 0 0 / ${value})`;
    screen.style.display = box ? "block" : "none";
    if (box) {
      screen.style.left = `${box.x}px`;
      screen.style.top = `${box.y}px`;
      screen.style.width = `${box.width}px`;
      screen.style.height = `${box.height}px`;
      screen.style.background = lines(period, offset, alpha(amount), alpha(0));
      element.style.maskImage = "none";
    } else {
      // Cut out of what is drawn, since over it they would show around the letters too.
      element.style.maskImage = lines(period, offset, alpha(1 - amount), alpha(1));
    }
  },
};
