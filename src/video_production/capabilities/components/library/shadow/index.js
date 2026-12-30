/** A color with `opacity` of what it has. */
function faded(color, opacity) {
  const own = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1;
  const alpha = Math.round(own * opacity * 255);
  return `${color.slice(0, 7)}${alpha.toString(16).padStart(2, "0")}`;
}

export default {
  setup: ({ element }) => ({ element }),

  render({ params, height }, { element }) {
    const angle = (params.angle * Math.PI) / 180;
    const distance = (params.distance / 100) * height;
    const x = Math.cos(angle) * distance;
    const y = Math.sin(angle) * distance;
    const soft = (params.softness / 100) * height;
    element.style.filter = `drop-shadow(${x}px ${y}px ${soft}px ${faded(params.color, params.opacity / 100)})`;
  },
};
