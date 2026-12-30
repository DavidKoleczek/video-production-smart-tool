// Enough steps between clear and dark that where it starts cannot be seen.
const STEPS = 12;

export default {
  setup({ overlay }) {
    const shade = document.createElement("div");
    shade.style.position = "absolute";
    overlay.append(shade);
    return { shade, lastArea: "", lastBg: "" };
  },

  render({ params, width, height, box }, state) {
    const { shade } = state;
    const area = box ?? { x: 0, y: 0, width, height };
    const areaKey = `${area.x}:${area.y}:${area.width}:${area.height}`;
    if (areaKey !== state.lastArea) {
      state.lastArea = areaKey;
      shade.style.left = `${area.x}px`;
      shade.style.top = `${area.y}px`;
      shade.style.width = `${area.width}px`;
      shade.style.height = `${area.height}px`;
    }
    const bgKey = `${params.color}:${params.size}:${params.softness}:${params.amount}`;
    if (bgKey !== state.lastBg) {
      state.lastBg = bgKey;
      const color = params.color.slice(0, 7);
      // From the middle to the corners is 100.
      const start = params.size * (1 - params.softness / 200);
      const end = Math.max(start + 0.5, start + (118 - start) * (params.softness / 100));
      const stops = Array.from({ length: STEPS + 1 }, (_, index) => {
        const along = index / STEPS;
        const alpha = Math.round(255 * (params.amount / 100) * along * along * (3 - 2 * along));
        return `${color}${alpha.toString(16).padStart(2, "0")} ${start + (end - start) * along}%`;
      });
      shade.style.background = `radial-gradient(ellipse farthest-corner, ${stops.join(", ")})`;
    }
  },
};
