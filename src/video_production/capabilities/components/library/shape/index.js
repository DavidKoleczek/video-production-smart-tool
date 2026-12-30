const SVG = "http://www.w3.org/2000/svg";

const clamp = (value) => Math.min(1, Math.max(0, value));

/** The outline of a rectangle, clockwise from its top left, which is the way it is drawn on. */
function rectangle(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  return `M${x + r} ${y}H${x + width - r}A${r} ${r} 0 0 1 ${x + width} ${y + r}V${y + height - r}A${r} ${r} 0 0 1 ${x + width - r} ${y + height}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + height - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
}

/** The outline of an ellipse, clockwise from its top. */
function ellipse(x, y, width, height) {
  const across = width / 2;
  const down = height / 2;
  return `M${x + across} ${y}A${across} ${down} 0 1 1 ${x + across} ${y + height}A${across} ${down} 0 1 1 ${x + across} ${y}Z`;
}

export default {
  setup({ root, width, height }) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible";
    svg.innerHTML = `<g><path pathLength="1" /><path stroke="none" /></g>`;
    root.append(svg);
    const [outline, head] = svg.querySelectorAll("path");
    return { all: svg.querySelector("g"), outline, head };
  },

  render({ params, width: canvasWidth, height: canvasHeight }, { outline, head }) {
    const width = (params.width / 100) * canvasWidth;
    const height = (params.height / 100) * canvasHeight;
    const stroke = (params.stroke_width / 100) * canvasHeight;
    const drawn = clamp(params.draw / 100);
    const x = (canvasWidth - width) / 2;
    const y = (canvasHeight - Math.abs(height)) / 2;
    const isOpen = params.shape === "line" || params.shape === "arrow";

    outline.setAttribute("stroke", stroke > 0 ? params.stroke : "none");
    outline.setAttribute("stroke-width", stroke);
    outline.setAttribute("stroke-linejoin", params.radius > 0 ? "round" : "miter");
    // Nothing of it is left at 0, where a dash with no length would still show its ends.
    outline.style.visibility = drawn > 0 ? "inherit" : "hidden";
    head.style.visibility = params.shape === "arrow" && drawn > 0 ? "inherit" : "hidden";

    if (!isOpen) {
      const radius = (params.radius / 100) * Math.min(width, Math.abs(height)) * 0.5;
      const path =
        params.shape === "ellipse"
          ? ellipse(x, y, width, Math.abs(height))
          : rectangle(x, y, width, Math.abs(height), radius);
      outline.setAttribute("d", path);
      outline.setAttribute("stroke-dasharray", drawn < 1 ? `${drawn} 2` : "none");
      outline.setAttribute("fill", params.fill);
      // The outline leads, and the inside fills in behind it.
      outline.setAttribute("fill-opacity", clamp(drawn * 2 - 1));
      return;
    }

    const length = Math.hypot(width, height);
    const [across, up] = length > 0 ? [width / length, -height / length] : [1, 0];
    const startX = (canvasWidth - width) / 2;
    const startY = (canvasHeight + height) / 2;
    const end = length * drawn;
    const isArrow = params.shape === "arrow";
    const size = isArrow ? Math.min(stroke * 4.2, length * 0.6) * clamp(drawn * 6) : 0;
    // The line stops inside the head, so its square end does not show at the point.
    const stop = Math.max(0, end - size * 0.7);
    outline.setAttribute("d", `M${startX} ${startY}L${startX + across * stop} ${startY + up * stop}`);
    outline.setAttribute("stroke-dasharray", "none");
    outline.setAttribute("fill", "none");
    outline.setAttribute("stroke-linecap", params.radius > 0 ? "round" : "butt");
    if (isArrow) {
      const [tipX, tipY] = [startX + across * end, startY + up * end];
      const [backX, backY] = [tipX - across * size, tipY - up * size];
      const wide = size * 0.5;
      head.setAttribute(
        "d",
        `M${tipX} ${tipY}L${backX - up * wide} ${backY + across * wide}L${backX + up * wide} ${backY - across * wide}Z`,
      );
      head.setAttribute("fill", params.stroke);
    }
  },

  bounds: ({ all }) => all,
};
