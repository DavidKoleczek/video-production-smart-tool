const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => 1 - (1 - clamp(x)) ** 4;
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
const ink = "#12161c";
const shots = [
  ["05", 0.5],
  ["07", 0.35],
  ["08", 0.64],
  ["10", 0.59],
  ["09", 0.15],
  ["11", 0.08],
  ["12", 0.42],
  ["13", 0.32],
  ["15", 0.5],
  ["14", 0.34],
  ["16", 0.73],
];
const beat = 2;
const reelEnd = beat - 0.05;
const pitch = 272;
const perforation = pitch / 8;
const tail = 4 * perforation;
const stockHeight = 210;

function film(c, frames, end) {
  const start = end - frames.length * pitch - tail;
  const edge = stockHeight / 2;
  const emulsion = c.createLinearGradient(0, -edge, 0, edge);
  emulsion.addColorStop(0, "#3c3f46");
  emulsion.addColorStop(0.035, "#1c1f26");
  emulsion.addColorStop(0.27, "#0f1116");
  emulsion.addColorStop(0.88, "#111318");
  emulsion.addColorStop(1, "#292b33");
  c.save();
  c.beginPath();
  c.roundRect(start, -edge, end - start, stockHeight, [0, 13, 13, 0]);
  for (let x = start + perforation / 2; x < end; x += perforation) {
    if (Math.abs(x) > 1080) continue;
    c.roundRect(x - 9, -97, 18, 13, 2.7);
    c.roundRect(x - 9, 84, 18, 13, 2.7);
  }
  c.fillStyle = emulsion;
  c.fill("evenodd");
  for (let i = 0; i < frames.length; i++) {
    const x = start + (i + 0.5) * pitch;
    if (Math.abs(x) > 1080) continue;
    const img = frames[i];
    const h = img.width * 9 / 16;
    const y = (img.height - h) * shots[i][1];
    c.save();
    c.beginPath();
    c.roundRect(x - 131, -74, 262, 148, 3.5);
    c.clip();
    c.drawImage(img, 0, y, img.width, h, x - 131, -74, 262, 148);
    c.strokeStyle = "#08090e85";
    c.lineWidth = 3;
    c.stroke();
    c.restore();
  }
  c.restore();
}

function guides(c, end, accent) {
  const release = smooth((pitch - end) / pitch);
  if (release === 1) return;
  for (const side of [1, -1]) {
    c.save();
    c.globalAlpha = 1 - release;
    c.scale(1, side);
    c.translate(0, -stockHeight / 2 - 7 - 15 * release);
    c.fillStyle = accent;
    c.beginPath();
    c.moveTo(-16, -18);
    c.quadraticCurveTo(-18, -21, -13, -21);
    c.lineTo(13, -21);
    c.quadraticCurveTo(18, -21, 16, -18);
    c.lineTo(3, -2);
    c.quadraticCurveTo(0, 1.5, -3, -2);
    c.closePath();
    c.fill();
    c.restore();
  }
}

function reel(c, frames, t, accent) {
  if (t >= reelEnd) return;
  const p = t / reelEnd;
  const scale = 1.47 - 0.24 * smooth(p);
  const initial = (frames.length - 2.5) * pitch + tail;
  const distance = initial + 960 / scale;
  const end = initial - distance * (0.08 * p + 0.92 * p ** 2);
  c.save();
  c.translate(960, 540);
  c.scale(scale, scale);
  film(c, frames, end);
  guides(c, end, accent);
  c.restore();
}

function logo(c, params, t) {
  const end = params.closing;
  const reveal = end ? 1 : smooth((t - beat + 0.12) / 0.12);
  const hit = end ? 0 : Math.max(0, t - beat);
  const settle = hit * 18 * Math.exp(-hit * 18);
  const scale = 0.62 + 0.38 * reveal + 0.064 * settle;
  const y = end ? 522 : 592;
  const font = s => `620 ${s}px "Geist Variable", sans-serif`;
  c.font = font(144);
  c.letterSpacing = "-5.2px";
  const size = 144 * Math.min(1, 1590 / c.measureText(params.title).width);
  c.font = font(size);
  const w = c.measureText(params.title).width;
  const left = (1920 - w - 0.38 * size) / 2;
  const square = size * 0.27;
  const right = left + w + size * 0.1;
  c.save();
  c.translate(960, 540);
  c.scale(scale, scale);
  c.translate(-960, -540);
  c.globalAlpha = reveal;
  c.fillStyle = ink;
  c.fillText(params.title, left, y);
  const dotTime = end ? t : t - beat;
  if (dotTime >= 0) {
    const bounce = 1 + 0.33 * Math.sin(Math.PI * smooth(dotTime / 0.22));
    c.fillStyle = params.accent;
    c.fillRect(right + square / 2 - square * bounce / 2, y - square * bounce, square * bounce, square * bounce);
  }
  c.restore();
  if (end) {
    c.textAlign = "center";
    c.letterSpacing = "-1.15px";
    c.font = '430 46px "Geist Variable", sans-serif';
    const rise = ease((t - 0.18) / 0.43);
    c.globalAlpha = rise;
    c.fillStyle = "#353e49";
    c.fillText(params.address, 960, 624 + (1 - rise) * 26);
    c.letterSpacing = "0px";
    c.globalAlpha = smooth((t - 0.33) / 0.34);
    c.fillStyle = "#56606b";
    c.font = '440 25px "Geist Variable", sans-serif';
    c.fillText(params.credit, 960, 994);
  }
}

export default {
  async setup({ root, width, height, asset }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    root.append(canvas);
    const frames = await Promise.all(shots.map(async ([id]) => {
      const image = new Image();
      image.src = asset(`assets/frames/${id}.jpg`);
      await image.decode();
      return image;
    }));
    await document.fonts.load('620 144px "Geist Variable"');
    return { c: canvas.getContext("2d"), frames };
  },
  render({ width, height, t, params }, { c, frames }) {
    c.save();
    c.scale(width / 1920, height / 1080);
    c.fillStyle = "#e7ecf1";
    c.fillRect(0, 0, 1920, 1080);
    if (params.closing || t > beat - 0.12) logo(c, params, t);
    if (!params.closing) reel(c, frames, t, params.accent);
    c.restore();
  },
};
