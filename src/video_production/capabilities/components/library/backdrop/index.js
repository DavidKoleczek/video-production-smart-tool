const TURN = Math.PI * 2;
// How far below the canvas a hill goes on, so its foot is never seen.
const BELOW = 40;

/** A ridge from side to side, filled down to the bottom. Its waves are long, and slide past each other. */
function hill(context, width, height, { level, tall, long, drift, turn }, time) {
  context.beginPath();
  context.moveTo(0, height + BELOW);
  for (let step = 0; step <= 64; step += 1) {
    const x = (step / 64) * width;
    const along = (step / 64) * TURN;
    const rise =
      Math.sin(along * long + turn + time * drift) * 0.62 +
      Math.sin(along * long * 1.83 + turn * 2.1 - time * drift * 0.7) * 0.38;
    context.lineTo(x, height * (level - tall * rise));
  }
  context.lineTo(width, height + BELOW);
  context.closePath();
  context.fill();
}

function disc(context, x, y, radius) {
  context.beginPath();
  context.arc(x, y, radius, 0, TURN);
  context.fill();
}

const STYLES = {
  hills(context, { width, height, params }, time, turns) {
    context.fillStyle = params.third;
    const rise = Math.sin(time * 0.16 + turns[0]);
    disc(context, width * (0.7 + 0.015 * Math.sin(time * 0.11)), height * (0.44 - 0.03 * rise), height * 0.13);
    context.fillStyle = params.first;
    hill(context, width, height, { level: 0.6, tall: 0.09, long: 0.62, drift: 0.13, turn: turns[1] }, time);
    context.fillStyle = params.second;
    hill(context, width, height, { level: 0.76, tall: 0.07, long: 0.85, drift: -0.17, turn: turns[2] }, time);
    context.fillStyle = params.background;
    hill(context, width, height, { level: 0.91, tall: 0.045, long: 1.1, drift: 0.21, turn: turns[3] }, time);
  },

  discs(context, { width, height, params }, time, turns) {
    const sway = (index, speed) => Math.sin(time * speed + turns[index]);
    context.fillStyle = params.first;
    disc(context, width * (0.2 + 0.04 * sway(0, 0.13)), height * (0.86 + 0.05 * sway(1, 0.17)), height * 0.74);
    context.fillStyle = params.second;
    disc(context, width * (0.88 + 0.04 * sway(2, 0.11)), height * (0.16 + 0.05 * sway(3, 0.15)), height * 0.52);
    context.fillStyle = params.third;
    disc(context, width * (0.79 + 0.03 * sway(1, 0.19)), height * (0.74 + 0.05 * sway(2, 0.14)), height * 0.085);
  },

  strips(context, { width, height, params }, time) {
    const strips = [
      { color: params.first, at: 0.12, wide: 0.2, speed: 0.012 },
      { color: params.second, at: 0.46, wide: 0.11, speed: 0.021 },
      { color: params.third, at: 0.63, wide: 0.012, speed: 0.034 },
      { color: params.first, at: 0.78, wide: 0.06, speed: 0.027 },
    ];
    context.save();
    context.translate(width / 2, height / 2);
    context.rotate(-Math.PI / 6);
    const reach = Math.hypot(width, height);
    for (const { color, at, wide, speed } of strips) {
      const along = (((at + time * speed) % 1) + 1) % 1;
      context.fillStyle = color;
      // From one side of the canvas to the other and once its own width past, so none appears or goes in view.
      const x = (along * (1 + 2 * wide) - 0.5 - wide) * reach;
      context.fillRect(x - (wide * reach) / 2, -reach, wide * reach, reach * 2);
    }
    context.restore();
  },
};

export default {
  setup({ root, width, height, random }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%";
    root.append(canvas);
    return { context: canvas.getContext("2d"), turns: Array.from({ length: 4 }, () => random() * TURN) };
  },

  render(frame, { context, turns }) {
    const { t, params, width, height } = frame;
    context.fillStyle = params.background;
    context.clearRect(0, 0, width, height);
    context.fillRect(0, 0, width, height);
    (STYLES[params.style] ?? STYLES.hills)(context, frame, t * params.speed, turns);
  },
};
