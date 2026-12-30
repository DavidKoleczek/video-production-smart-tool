const SVG = "http://www.w3.org/2000/svg";
let made = 0;

export default {
  setup({ element, overlay }) {
    made += 1;
    const id = `pixelate-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    // One point is kept out of each square, of the picture softened so that it stands for all of the square, and is
    // then grown to fill it.
    svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceGraphic" /><feComponentTransfer result="soft"><feFuncA type="linear" /></feComponentTransfer><feFlood flood-color="#000" result="point" /><feComposite in="point" in2="point" operator="over" result="cell" /><feTile in="cell" result="points" /><feComposite in="soft" in2="points" operator="in" /><feMorphology operator="dilate" /></filter>`;
    overlay.append(svg);
    const find = (name) => svg.querySelector(name);
    return {
      element,
      id,
      soften: find("feGaussianBlur"),
      alpha: find("feFuncA"),
      point: find("feFlood"),
      cell: find('[result="cell"]'),
      grow: find("feMorphology"),
      lastKey: "",
    };
  },

  render({ params, height, box }, state) {
    const { element, id, soften, alpha, point, cell, grow } = state;
    const size = Math.round((params.size / 100) * height);
    const key = box ? `${size}:${box.x}:${box.y}:${box.width}:${box.height}` : `${size}`;
    if (key === state.lastKey) {
      return;
    }
    state.lastKey = key;
    element.style.filter = size > 2 ? `url(#${id})` : "none";
    // Squares at the edge of a picture are cut off there, as they would be on a screen.
    element.style.clipPath =
      box && size > 2
        ? `polygon(${[
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ].map(([x, y]) => `${box.x + x * box.width}px ${box.y + y * box.height}px`)})`
        : "none";
    if (size <= 2) {
      return;
    }
    // Counted from the picture's corner, so the first ones are whole.
    const left = box ? box.x % size : 0;
    const top = box ? box.y % size : 0;
    soften.setAttribute("stdDeviation", size / 3);
    // Made solid again where softening let what is behind in at the picture's edges.
    alpha.setAttribute("slope", box ? 255 : 1);
    const dot = Math.max(2, Math.round(size / 8));
    const middle = Math.floor((size - dot) / 2);
    for (const [name, value] of Object.entries({ x: left + middle, y: top + middle, width: dot, height: dot })) {
      point.setAttribute(name, value);
    }
    for (const [name, value] of Object.entries({ x: left, y: top, width: size, height: size })) {
      cell.setAttribute(name, value);
    }
    grow.setAttribute("radius", Math.ceil((size - dot) / 2));
  },
};
