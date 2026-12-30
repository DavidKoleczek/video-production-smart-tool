// Those whose two digits are not all of them.
const EXACT = { 1.33: 4 / 3, 0.56: 9 / 16 };

export default {
  setup({ overlay }) {
    const bars = [0, 1].map(() => {
      const bar = document.createElement("div");
      bar.style.position = "absolute";
      overlay.append(bar);
      return bar;
    });
    return { bars };
  },

  render({ params, width, height, box }, { bars }) {
    const area = box ?? { x: 0, y: 0, width, height };
    const shape = EXACT[params.shape] ?? Number(params.shape);
    const closed = params.amount / 100;
    // Bars above and below for a wider picture, and at the sides for a narrower one.
    const isWider = shape > area.width / area.height;
    const spare = isWider ? area.height - area.width / shape : area.width - area.height * shape;
    const thick = Math.max(0, (spare / 2) * closed);
    bars.forEach((bar, index) => {
      const across = isWider ? 0 : index * (area.width - thick);
      const down = isWider ? index * (area.height - thick) : 0;
      bar.style.left = `${area.x + across}px`;
      bar.style.top = `${area.y + down}px`;
      bar.style.width = `${isWider ? area.width : thick}px`;
      bar.style.height = `${isWider ? thick : area.height}px`;
      bar.style.background = params.color;
    });
  },
};
