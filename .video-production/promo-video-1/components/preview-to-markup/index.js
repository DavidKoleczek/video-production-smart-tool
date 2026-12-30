const smooth = (t, a, b) => {
  const p = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return p * p * (3 - 2 * p);
};

const mix = (a, b, p) => a + (b - a) * p;

// Both monitors share one moving rectangle. Change the footage first,
// then let the editor fall away around it as the drawing tools come in.
const preview = { x: 198.75 + 0.87 * 28, y: 75 + 0.87 * 94, w: 0.87 * 1043 };
const markup = { x: 334, y: 278, w: 1252 };

function move(element, original, rect, scale) {
  const k = rect.w / original.w;
  const x = (rect.x - original.x * k) * scale;
  const y = (rect.y - original.y * k) * scale;
  element.style.transformOrigin = "0 0";
  element.style.transform = `translate(${x}px,${y}px) scale(${k})`;
}

export default {
  setup: ({ from, to }) => ({ from, to }),
  render({ progress, width }, { from, to }) {
    const p = smooth(progress, 0.14, 1);
    const scale = width / 1920;
    const rect = {
      x: mix(preview.x, markup.x, p),
      y: mix(preview.y, markup.y, p),
      w: mix(preview.w, markup.w, p),
    };
    if (from) {
      move(from, preview, rect, scale);
      from.style.opacity = 1 - smooth(progress, 0.23, 0.68);
    }
    if (to) {
      move(to, markup, rect, scale);
      // Keep the edge of the 4:3 source behind the matte at fractional scales.
      to.style.clipPath = "inset(3px)";
      const chrome = smooth(progress, 0.45, 0.91);
      const outside = `rgba(0,0,0,${chrome})`;
      to.style.opacity = smooth(progress, 0, 0.23);
      to.style.maskImage = `linear-gradient(black, black), linear-gradient(${outside}, ${outside})`;
      to.style.maskPosition = `${markup.x * scale}px ${markup.y * scale}px, 0 0`;
      to.style.maskSize = `${markup.w * scale}px ${markup.w * scale * 9 / 16}px, 100% 100%`;
      to.style.maskRepeat = "no-repeat";
    }
  },
};
