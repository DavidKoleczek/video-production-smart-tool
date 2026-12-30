const SVG = "http://www.w3.org/2000/svg";
let made = 0;

export default {
  setup({ element, overlay }) {
    made += 1;
    const id = `blur-${made}`;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    // A picture that ends at an edge would let what is behind it in there. Made solid again and cut to its own shape,
    // it is blurred up to the edge.
    svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feGaussianBlur /><feComponentTransfer><feFuncA type="linear" slope="255" /></feComponentTransfer><feComposite in2="SourceGraphic" operator="in" /></filter>`;
    overlay.append(svg);
    return { element, id, soften: svg.querySelector("feGaussianBlur"), lastRadius: -1, lastFilter: "" };
  },

  render({ params, height, box }, state) {
    const { element, id, soften } = state;
    const radius = (params.amount / 100) * height;
    let filter;
    if (radius < 0.05) {
      filter = "none";
    } else if (box) {
      if (radius !== state.lastRadius) {
        state.lastRadius = radius;
        soften.setAttribute("stdDeviation", radius);
      }
      filter = `url(#${id})`;
    } else {
      filter = `blur(${radius}px)`;
    }
    if (filter !== state.lastFilter) {
      state.lastFilter = filter;
      element.style.filter = filter;
    }
  },
};
