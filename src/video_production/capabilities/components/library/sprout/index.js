const SVG = "http://www.w3.org/2000/svg";
const TURN = Math.PI * 2;

// In its own units, with the ground at 0 and heights up from there. It is some 330 tall.
const HIP = 116;
const THIGH = 56;
const SHIN = 60;
const STRIDE = 50;
const LIFT = 34;
const SHOULDER = 142;
const HEAD = 262;
// How many canvas heights a unit is.
const UNIT = 0.0017;
// Where the ground is, as a part of the canvas's height.
const GROUND = 0.79;
// Two steps a second, which is an easy walk.
const TURNS_PER_SECOND = 1;

const at = (...points) => points.map((each) => each.toFixed(1)).join(" ");
const mix = (a, b, amount) => a + (b - a) * amount;
const smooth = (p) => p * p * (3 - 2 * p);

/** Where a foot is, `phase` of the way through a turn: half on the ground going back, half in the air coming forward. */
function footAt(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.5) {
    return { x: mix(STRIDE, -STRIDE, p * 2), y: 0, tilt: 0 };
  }
  const swing = (p - 0.5) * 2;
  const height = Math.sin(Math.PI * swing);
  return {
    x: mix(-STRIDE, STRIDE, smooth(swing)),
    y: LIFT * height ** 0.8,
    // Off the toes, and down on the heel.
    tilt: mix(38, -22, swing) * height ** 0.5,
  };
}

/** The bend of a leg, forward, from a hip to an ankle. */
function kneeOf(hipX, hipY, ankleX, ankleY) {
  const across = ankleX - hipX;
  const down = ankleY - hipY;
  const far = Math.min(Math.hypot(across, down), THIGH + SHIN - 0.5);
  const reach = Math.acos((THIGH ** 2 + far ** 2 - SHIN ** 2) / (2 * THIGH * far));
  const angle = Math.atan2(down, across) - reach;
  return [hipX + THIGH * Math.cos(angle), hipY + THIGH * Math.sin(angle)];
}

/** An arm as its shoulder, what it bends toward, and its hand. */
const arm = (shoulder, bend, hand) => ({ shoulder, bend, hand });

function walking(time) {
  const phase = time * TURNS_PER_SECOND;
  // Lowest as both feet are down, highest as one passes the other.
  const bob = -Math.cos(phase * 2 * TURN + 0.6);
  const swing = Math.sin(phase * TURN + 0.4 + TURN / 4);
  const swung = (way) =>
    arm([way * -4, SHOULDER], [way * swing * 34 - 14, SHOULDER - 48], [way * swing * 86, 98 + 16 * Math.abs(swing)]);
  return {
    feet: [footAt(phase), footAt(phase + 0.5)],
    up: 4.5 * bob - 5,
    lean: 5 + 1.2 * swing,
    stretch: 0.024 * bob,
    // One is behind the body, and the other in front of it.
    behind: [swung(1)],
    front: swung(-1),
    leaf: 13 * Math.sin(phase * 2 * TURN - 0.9) - 7,
    look: 8,
  };
}

function standing(action, time) {
  const breath = Math.sin(time * TURN * 0.32);
  const wave = Math.sin(time * TURN * 1.5);
  const isWaving = action === "wave";
  const hanging = (side) => arm([side * 58, SHOULDER + 6], [side * 104, SHOULDER - 14], [side * 88, 88 + 3 * breath]);
  return {
    feet: [
      { x: 28, y: 0, tilt: 0 },
      { x: -28, y: 0, tilt: 0 },
    ],
    up: 1.5 * breath - 3,
    lean: isWaving ? -5 + 1.6 * wave : 0,
    stretch: 0.012 * breath,
    behind: [
      isWaving
        ? arm([58, SHOULDER + 14], [126, SHOULDER + 24], [112 + 27 * wave, 262 - 10 * Math.abs(wave)])
        : hanging(1),
      hanging(-1),
    ],
    front: null,
    // What hangs loose is always a little late.
    leaf: isWaving ? 10 * Math.sin(time * TURN * 1.5 - 1.2) : 4 * Math.sin(time * TURN * 0.32 - 1.1),
    look: isWaving ? 5 : 10 * Math.tanh(4 * Math.sin(time * TURN * 0.13)),
  };
}

const BODY = "M0 -66C50 -66 74 -104 74 -158C74 -222 44 -262 0 -262C-44 -262 -74 -222 -74 -158C-74 -104 -50 -66 0 -66Z";
const LEAF = "M0 0C6 -34 40 -52 72 -44C64 -14 34 6 0 0Z";
const FOOT = "M-12 1C-15 -18 10 -21 26 -9C33 -2 32 5 23 5L-7 5C-10 5 -12 4 -12 1Z";

// A limb is two lines, the wider one the outline of the other.
const LIMB = '<path class="edge" stroke-width="29" /><path class="flesh" stroke-width="15" />';
const LEG = `<g class="leg">${LIMB}<path class="skin foot" d="${FOOT}" /></g>`;
const ARM = `<g class="arm">${LIMB}</g>`;
const MARKUP = `
  ${ARM}${ARM}${LEG}${LEG}
  <g class="body">
    <g class="leaves">
      <path class="edge" d="M0 6C2 -10 0 -18 -2 -28" stroke-width="22" />
      <path class="stem" d="M0 6C2 -10 0 -18 -2 -28" stroke-width="8" />
      <path class="leaf" d="${LEAF}" transform="translate(-2 -26)" />
      <path class="leaf" d="${LEAF}" transform="translate(-2 -24) scale(-0.72 0.72)" />
    </g>
    <path class="skin" d="${BODY}" />
    <g class="face">
      <ellipse class="dark" cx="-20" cy="-196" rx="7.5" />
      <ellipse class="dark" cx="26" cy="-196" rx="7.5" />
      <path class="edge" d="M-7 -174C-2 -165 8 -165 13 -174" stroke-width="7" />
    </g>
  </g>
  ${ARM}`;

function bend(limb, x1, y1, x2, y2, x3, y3) {
  for (const line of limb.querySelectorAll(".edge, .flesh")) {
    line.setAttribute("d", `M${at(x1, y1)}Q${at(x2, y2, x3, y3)}`);
  }
}

export default {
  setup({ root }) {
    const svg = document.createElementNS(SVG, "svg");
    svg.style.cssText = `position: absolute; overflow: visible; width: 1px; height: 1px; left: 50%; top: ${GROUND * 100}%`;
    svg.innerHTML = `<style>.skin, .leaf { paint-order: stroke; stroke-width: 14px }</style><g fill="none" stroke-linecap="round" stroke-linejoin="round">${MARKUP}</g>`;
    root.append(svg);
    const all = (names) => [...svg.querySelectorAll(names)];
    const [figure] = all("g");
    return {
      figure,
      legs: all(".leg"),
      arms: all(".arm"),
      body: all(".body")[0],
      leaves: all(".leaves")[0],
      face: all(".face")[0],
      eyes: all("ellipse"),
      colored: {
        fill: { color: all(".skin"), accent: all(".leaf"), line: all(".dark") },
        stroke: { color: all(".flesh"), accent: all(".stem"), line: all(".edge, .skin, .leaf") },
      },
    };
  },

  render({ t, duration, params, height }, { figure, legs, arms, body, leaves, face, eyes, colored }) {
    const time = t * params.speed;
    const isWalking = params.action === "walk";
    const pose = isWalking ? walking(time) : standing(params.action, time);
    const { up, lean, stretch } = pose;
    const way = isWalking ? ({ left: -1, right: 1 }[params.goes] ?? 0) : 0;
    // As far as its feet push it, so they never slide, and in the middle of the canvas halfway through.
    const walked = way * (t - duration / 2) * params.speed * TURNS_PER_SECOND * STRIDE * 4;
    figure.setAttribute("transform", `scale(${UNIT * height}) translate(${walked} 0)${way < 0 ? " scale(-1 1)" : ""}`);
    for (const [property, parts] of Object.entries(colored)) {
      for (const [name, elements] of Object.entries(parts)) {
        for (const element of elements) {
          element.setAttribute(property, params[name]);
        }
      }
    }

    pose.feet.forEach((foot, index) => {
      // The first is the one nearer to us, so it is drawn after the other.
      const leg = legs[1 - index];
      const hip = [index === 0 ? 12 : -12, -(HIP + up)];
      const ankle = [foot.x, -(foot.y + 14)];
      bend(leg, ...hip, ...kneeOf(...hip, ...ankle), ...ankle);
      leg.lastElementChild.setAttribute(
        "transform",
        `translate(${at(ankle[0], ankle[1] + 9)}) rotate(${foot.tilt.toFixed(1)})`,
      );
    });

    const [first, second, front] = arms;
    [first, second, front].forEach((limb, index) => {
      const held = index === 2 ? pose.front : pose.behind[index];
      limb.style.display = held ? "inline" : "none";
      if (held) {
        const points = [held.shoulder, held.bend, held.hand].flatMap(([x, y]) => [x + lean * 1.4, -(y + up)]);
        bend(limb, ...points);
      }
    });

    body.setAttribute(
      "transform",
      `translate(0 ${-up}) rotate(${lean} 0 -90) translate(0 -66) scale(${1 - stretch} ${1 + stretch}) translate(0 66)`,
    );
    leaves.setAttribute("transform", `translate(0 ${-HEAD}) rotate(${pose.leaf.toFixed(1)})`);
    face.setAttribute("transform", `translate(${pose.look} 0)`);
    // A blink every few seconds, now and then two.
    const isBlinking = [0.31, 0.38, 0.86].some((start) => {
      const since = ((((time / 6.4) % 1) + 1) % 1) - start;
      return since > 0 && since < 0.02;
    });
    for (const eye of eyes) {
      eye.setAttribute("ry", isBlinking ? 1.2 : 10);
    }
  },

  bounds: ({ figure }) => figure,
};
