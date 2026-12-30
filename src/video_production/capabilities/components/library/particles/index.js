const TURN = Math.PI * 2;
// How far past the canvas each one goes before it comes back on the other side, as a part of the canvas.
const MARGIN = 0.08;

const clamp = (value) => Math.min(1, Math.max(0, value));
const wrap = (value) => ((value % 1) + 1) % 1;

/** The numbers one particle is made from. They go by its place alone, so more of them never moves the others. */
function numbers(seed, index) {
  let state = (seed * 7919 + index * 104729 + 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function particle(seed, index) {
  const next = numbers(seed, index);
  return {
    x: next(),
    y: next(),
    // From far, 0, to near, 1. Most are far.
    near: next() ** 2,
    turn: next() * TURN,
    pace: 0.6 + next() * 0.8,
    sway: next(),
    isSecond: next() < 0.35,
  };
}

/** Where on the canvas a part of the way across or down is, with the margins around it. */
const onto = (part, size) => (wrap(part) * (1 + 2 * MARGIN) - MARGIN) * size;

const STYLES = {
  dust(context, { x, y, near, turn, pace, sway }, { t, wind, unit, width, height }) {
    const across = onto(
      x + t * (0.006 * pace + wind * 0.03 * (0.4 + near)) + 0.02 * Math.sin(t * 0.5 * pace + turn),
      width,
    );
    const down = onto(y - t * 0.008 * pace + 0.025 * Math.cos(t * 0.37 * pace + turn), height);
    // Turning in the light, each now and then catches it.
    const glint = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (0.6 + sway) + turn)) ** 2;
    context.globalAlpha = (0.3 + 0.6 * near) * glint;
    context.beginPath();
    context.arc(across, down, (1.8 + 6.4 * near) * unit, 0, TURN);
    context.fill();
  },

  snow(context, { x, y, near, turn, pace, sway }, { t, wind, unit, width, height }) {
    const fall = 0.055 + 0.13 * near;
    const drift = wind * 0.09 * (0.4 + near) + 0.012 * Math.sin(t * (0.5 + sway * 0.6) + turn);
    const across = onto(x + t * wind * 0.09 * (0.4 + near) + drift * 0.6, width);
    const down = onto(y + t * fall * pace, height);
    context.globalAlpha = 0.35 + 0.6 * near;
    context.beginPath();
    context.arc(across, down, (2.6 + 9 * near) * unit, 0, TURN);
    context.fill();
  },

  embers(context, { x, y, near, turn, pace, sway }, { t, wind, unit, width, height }) {
    const life = wrap(y + t * (0.1 + 0.12 * near) * pace);
    const weave = 0.018 * Math.sin(t * (1.4 + sway * 2) + turn) + 0.012 * Math.sin(t * 3.1 * pace + turn * 2);
    const across = onto(x + weave * (0.3 + life) + wind * 0.12 * life, width);
    const down = height * (1.04 - life * (0.55 + 0.55 * near));
    const flicker = 0.7 + 0.3 * Math.sin(t * (9 + sway * 8) + turn);
    context.globalAlpha = clamp(life * 8) * clamp((1 - life) * 1.8) * flicker;
    context.beginPath();
    context.arc(across, down, (2.2 + 5.5 * near) * unit * (1 - life * 0.6), 0, TURN);
    context.fill();
  },

  confetti(context, { x, y, near, turn, pace, sway }, { t, wind, unit, width, height }) {
    const across = onto(x + wind * t * 0.1 + 0.03 * Math.sin(t * (0.8 + sway) + turn), width);
    const down = onto(y + t * (0.16 + 0.16 * near) * pace, height);
    const size = (15 + 19 * near) * unit;
    context.save();
    context.translate(across, down);
    context.rotate(turn + t * (sway - 0.5) * 3);
    // Seen edge on and flat again as it tumbles.
    context.scale(1, Math.cos(t * (2.4 + sway * 3) + turn));
    context.globalAlpha = 1;
    context.fillRect(-size / 2, -size * 0.28, size, size * 0.56);
    context.restore();
  },
};

export default {
  setup({ root, width, height, seed }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%";
    root.append(canvas);
    return { context: canvas.getContext("2d"), seed, all: [] };
  },

  render({ t, params, width, height }, { context, seed, all }) {
    while (all.length < params.amount) {
      all.push(particle(seed, all.length));
    }
    context.globalAlpha = 1;
    context.clearRect(0, 0, width, height);
    const draw = STYLES[params.style] ?? STYLES.dust;
    const isMixed = params.style === "embers" || params.style === "confetti";
    const moment = { t: t * params.speed, wind: params.wind, unit: (params.size * height) / 1080, width, height };
    for (const each of all.slice(0, Math.round(params.amount))) {
      context.fillStyle = each.isSecond && isMixed ? params.accent : params.color;
      draw(context, each, moment);
    }
  },
};
