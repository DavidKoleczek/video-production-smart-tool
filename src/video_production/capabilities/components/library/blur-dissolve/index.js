const clamp = (value) => Math.min(1, Math.max(0, value));
const smooth = (p) => p * p * (3 - 2 * p);

function defocus(element, radius, { width, height }) {
  element.style.filter = radius > 0.05 ? `blur(${radius}px)` : "none";
  // A blur lets what is behind in at the picture's edges, so those are kept outside the canvas.
  element.style.transform = `scale(${1 + (4 * radius) / Math.min(width, height)})`;
}

export default {
  setup: ({ from, to }) => ({ from, to }),

  render(frame, { from, to }) {
    const { progress, params, height } = frame;
    const most = (params.amount / 100) * height;
    const crossed = smooth(clamp((progress - 0.28) / 0.44));
    if (from) {
      defocus(from, most * smooth(clamp(progress / 0.62)), frame);
      from.style.opacity = 1 - crossed;
    }
    if (to) {
      defocus(to, most * smooth(clamp((1 - progress) / 0.62)), frame);
      to.style.opacity = crossed;
      to.style.mixBlendMode = "plus-lighter";
    }
  },
};
