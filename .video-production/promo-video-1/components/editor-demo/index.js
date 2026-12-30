import { box, layer, paper } from "./draw.js";
import { chat, overview, staging } from "./chat.js";
import { markup } from "./markup.js";
import { compare, inspector, plan } from "./review.js";

const scenes = { chat, label: overview, stage: staging, mark: markup, before: compare, after: compare, plan, title: inspector };
const screens = {
  agena: "editor/01-chat.webp",
  hero: "editor/hero-editor.webp",
  mark: "editor/04-markup.webp",
  versions: "editor/05-versions.webp",
  plan: "editor/02-plan.webp",
  timeline: "editor/03-timeline.webp",
  site: "frames/site-two.jpg",
  13: "frames/13.jpg",
  15: "frames/15.jpg",
  14: "frames/14.jpg",
};

export default {
  async setup({ element, overlay, asset, width, height }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    overlay.append(canvas);
    const images = {};
    await Promise.all(Object.entries(screens).map(async ([key, file]) => {
      const image = new Image();
      image.src = asset("assets/" + file);
      await image.decode();
      images[key] = image;
    }));
    await Promise.all(["Geist Variable", "Geist Mono Variable"].map(family =>
      document.fonts.load(`500 32px "${family}"`)));
    const c = canvas.getContext("2d");
    c.imageSmoothingQuality = "high";
    return { c, element, images };
  },
  render(frame, state) {
    const { c } = state;
    layer(c, () => {
      c.scale(frame.width / 1920, frame.height / 1080);
      box(c, 0, 0, 1920, 1080, 0, paper);
      scenes[frame.params.view]({ ...state, frame });
    });
  },
};
