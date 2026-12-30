import type { Clip, Filmstrip, Peaks } from "@/connection/api";
import { heightOf } from "@/features/timeline/zones";
import { levelsOf, tilesOf, type Slice } from "@/features/timeline/waves";
import { isAnimated, numberAt } from "@/timeline/animate";
import { fadeAt, gainOf } from "@/timeline/sound";

/** Frames of a file, loaded. */
export type Strip = { strip: Filmstrip; picture: HTMLImageElement };

/** What is drawn of a clip under its name, all in pixels from the clip's start and the top of what is drawn. */
export type Drawing = {
  clip: Clip;
  scale: number;
  from: number;
  to: number;
  height: number;
  slice: Slice;
  strip: Strip | null;
  peaks: Peaks | null;
  /** Where its sound goes; null when it has none, or no room for it. */
  sound: { top: number; height: number } | null;
  /** Whether loudness grows both ways from the middle, rather than up from the bottom. */
  isMirrored: boolean;
  /** Whether the line of its volume shows. */
  hasLine: boolean;
  /** Whether it is turned off, so its picture is faint. */
  isOff: boolean;
  /** The color sound and lines are drawn in. */
  ink: string;
};

const WAVE_ALPHA = 0.62;
const FADE_ALPHA = 0.16;

function drawFilm(context: CanvasRenderingContext2D, drawing: Drawing) {
  const { strip, slice, from, to, sound, isOff } = drawing;
  const height = sound?.top ?? drawing.height;
  if (!strip || height < 8) {
    return;
  }
  const { count, interval, tile_width, tile_height } = strip.strip;
  const width = (tile_width / tile_height) * height;
  // A picture has no time of its own, so its copies start where the clip does.
  const isStill = count === 1;
  context.globalAlpha = isOff ? 0.35 : 1;
  for (const { x, source } of tilesOf(
    isStill ? { source: 0, perPixel: 0, loop: null } : slice,
    width,
    from,
    to,
  )) {
    const index = Math.min(
      count - 1,
      Math.max(0, Math.round(source / interval)),
    );
    // A pixel wider than its place, or a seam shows between two where the screen rounds them apart.
    context.drawImage(
      strip.picture,
      index * tile_width,
      0,
      tile_width,
      tile_height,
      x,
      0,
      width + 0.5,
      height,
    );
  }
  context.globalAlpha = 1;
}

function drawWave(context: CanvasRenderingContext2D, drawing: Drawing) {
  const { peaks, slice, clip, scale, from, to, sound, isMirrored, ink } =
    drawing;
  if (!peaks || !sound) {
    return;
  }
  const count = Math.ceil(to - from);
  const levels = levelsOf(
    peaks,
    { ...slice, source: slice.source + from * slice.perPixel },
    count,
  );
  const loudness = isAnimated(clip.sound.gain_db)
    ? null
    : gainOf(clip.sound.gain_db);
  context.globalAlpha = WAVE_ALPHA;
  context.fillStyle = ink;
  context.beginPath();
  const middle = sound.top + sound.height / 2;
  const bottom = sound.top + sound.height;
  const most = isMirrored ? sound.height - 4 : sound.height - 2;
  for (let index = 0; index < count; index += 1) {
    const t = (from + index) / scale;
    const gain = clip.sound.muted
      ? 0
      : (loudness ?? gainOf(numberAt(clip.sound.gain_db, t))) * fadeAt(clip, t);
    // Quiet speech would be a flat line at its true height beside music.
    const level = Math.min(1, levels[index] * gain) ** 0.75;
    const tall = Math.max(1, level * most);
    context.rect(
      from + index,
      isMirrored ? middle - tall / 2 : bottom - tall,
      1,
      tall,
    );
  }
  context.fill();
  context.globalAlpha = 1;
}

/** A fade as the part it takes away: flat, over the line the sound follows. */
function drawFade(
  context: CanvasRenderingContext2D,
  { clip, scale, sound, ink }: Drawing,
  isIn: boolean,
) {
  const seconds = isIn ? clip.sound.fade_in : clip.sound.fade_out;
  const width = seconds * scale;
  if (!sound || width < 2) {
    return;
  }
  const end = clip.duration * scale;
  const corner = isIn ? 0 : end;
  const way = isIn ? 1 : -1;
  const bottom = sound.top + sound.height;
  const line = new Path2D();
  line.moveTo(corner, bottom);
  const steps = Math.max(8, Math.min(48, Math.round(width / 3)));
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    line.lineTo(
      corner + way * width * progress,
      bottom - sound.height * Math.sin((progress * Math.PI) / 2),
    );
  }
  const taken = new Path2D(line);
  taken.lineTo(corner, sound.top);
  taken.closePath();
  context.fillStyle = ink;
  context.globalAlpha = FADE_ALPHA;
  context.fill(taken);
  context.globalAlpha = 0.8;
  context.strokeStyle = ink;
  context.lineWidth = 1;
  context.stroke(line);
  context.globalAlpha = 1;
}

function drawVolume(
  context: CanvasRenderingContext2D,
  { clip, scale, from, to, sound, ink }: Drawing,
) {
  if (!sound) {
    return;
  }
  const { gain_db } = clip.sound;
  const at = (x: number) =>
    sound.top + sound.height * (1 - heightOf(numberAt(gain_db, x / scale)));
  context.beginPath();
  context.moveTo(from, at(from));
  if (isAnimated(gain_db)) {
    for (let x = from + 2; x < to; x += 2) {
      context.lineTo(x, at(x));
    }
  }
  context.lineTo(to, at(to));
  context.strokeStyle = ink;
  context.lineWidth = 1.5;
  context.stroke();
}

/** Draw a clip's picture and sound, on a context whose origin is where the clip starts. */
export function drawClip(context: CanvasRenderingContext2D, drawing: Drawing) {
  context.imageSmoothingQuality = "high";
  drawFilm(context, drawing);
  drawWave(context, drawing);
  drawFade(context, drawing, true);
  drawFade(context, drawing, false);
  if (drawing.hasLine) {
    drawVolume(context, drawing);
  }
}
