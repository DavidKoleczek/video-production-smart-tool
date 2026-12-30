const clamp = (value) => Math.min(1, Math.max(0, value));
const smooth = (p) => p * p * (3 - 2 * p);

/** Fades an element out toward its edges, so it has no frame while it is smaller than the canvas. */
function feather(element, width) {
  const fade = `transparent, #000 ${width}%, #000 ${100 - width}%, transparent`;
  element.style.maskImage = width > 0 ? `linear-gradient(90deg, ${fade}), linear-gradient(${fade})` : "none";
  element.style.maskComposite = "intersect";
}

export default {
  setup: ({ from, to }) => ({ from, to }),

  render({ progress, params }, { from, to }) {
    // Out is the same move played backward, with the sides changed over.
    const isIn = params.way === "in";
    const [near, far, p] = isIn ? [from, to, progress] : [to, from, 1 - progress];
    const origin = `${params.x}% ${params.y}%`;
    if (near) {
      near.style.transformOrigin = origin;
      near.style.transform = `scale(${1 + 1.8 * p ** 2.4})`;
      // It stays under the other until that covers the canvas, or the dark would show around it.
      near.style.opacity = 1 - smooth(clamp((p - 0.5) / 0.3));
      near.style.zIndex = 0;
    }
    if (far) {
      const small = 0.3 * (1 - clamp(p / 0.75)) ** 2.4;
      far.style.transformOrigin = origin;
      far.style.transform = `scale(${1 - small})`;
      far.style.opacity = smooth(clamp((p - 0.2) / 0.35));
      far.style.zIndex = 1;
      feather(far, small * 70);
    }
  },
};
