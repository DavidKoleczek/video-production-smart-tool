const FONTS = {
  geist: '"Geist Variable", system-ui, sans-serif',
  mono: '"Geist Mono Variable", ui-monospace, monospace',
  humanist: 'Optima, Candara, "Gill Sans", "Noto Sans", sans-serif',
  condensed: 'Bahnschrift, "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
  book: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif',
  contrast: 'Didot, "Bodoni MT", "Playfair Display", "Noto Serif Display", serif',
  slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif',
};

// Sizes are in the name's own, so the whole of it grows and shrinks together.
const STYLES = `
  .card { position: absolute; bottom: 9%; display: flex; align-items: stretch; line-height: 1.15 }
  .bar { width: 0.13em; flex: none }
  .plate { padding: 0.5em 1em 0.55em 0.62em; overflow: hidden }
  .right { flex-direction: row-reverse; text-align: right }
  .right .plate { padding: 0.5em 0.62em 0.55em 1em }
  .name { font-weight: 600; letter-spacing: -0.012em; white-space: nowrap }
  .role { font-size: 0.56em; margin-top: 0.34em; opacity: 0.78; white-space: nowrap }
`;

const clamp = (value) => Math.min(1, Math.max(0, value));
const land = (p) => 1 - (1 - p) ** 4;
const leave = (p) => p ** 3;

export default {
  setup({ root }) {
    root.innerHTML = `<style>${STYLES}</style><div class="card"><div class="bar"></div><div class="plate"><div class="name"></div><div class="role"></div></div></div>`;
    const find = (name) => root.querySelector(`.${name}`);
    return { card: find("card"), bar: find("bar"), plate: find("plate"), name: find("name"), role: find("role") };
  },

  render({ t, duration, params, height }, { card, bar, plate, name, role }) {
    const isRight = params.side === "right";
    card.classList.toggle("right", isRight);
    card.style.left = isRight ? "auto" : "6%";
    card.style.right = isRight ? "6%" : "auto";
    card.style.fontFamily = FONTS[params.font] ?? FONTS.geist;
    card.style.fontStretch = params.font === "condensed" ? "75%" : "normal";
    card.style.fontSize = `${(params.size / 100) * height}px`;
    card.style.color = params.color;
    bar.style.background = params.accent;
    plate.style.background = params.plate;
    name.textContent = params.name;
    role.textContent = params.role;
    role.style.display = params.role === "" ? "none" : "block";

    const enter = Math.min(0.85, duration * 0.35);
    const exit = Math.min(0.4, duration * 0.2);
    const out = leave(clamp((t - (duration - exit)) / exit));
    /** One part of coming in, from `from` to `to` of the whole of it, undone all at once on the way out. */
    const part = (from, to) => Math.min(land(clamp((t / enter - from) / (to - from))), 1 - out);

    // The bar stands up, the plate opens from it, and the words follow, the name ahead of the role.
    bar.style.transform = `scaleY(${part(0, 0.4)})`;
    bar.style.transformOrigin = "bottom";
    const shut = (1 - part(0.2, 0.75)) * 100;
    plate.style.clipPath = isRight ? `inset(0 0 0 ${shut}%)` : `inset(0 ${shut}% 0 0)`;
    const from = isRight ? 1 : -1;
    [
      [name, part(0.3, 0.9)],
      [role, part(0.42, 1)],
    ].forEach(([line, there]) => {
      line.style.transform = `translateX(${from * (1 - there) * 1.1}em)`;
      line.style.opacity = line === role ? there * 0.78 : there;
    });
  },

  cues: (params, duration) => [
    { id: "lands", at: Math.min(0.85, duration * 0.35) * 0.8, label: "Lands" },
    { id: "leaves", at: duration - Math.min(0.4, duration * 0.2), label: "Leaves" },
  ],

  bounds: ({ card }) => card,
};
