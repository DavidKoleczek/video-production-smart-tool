import type { ComponentModule, Context, Frame } from "./contract.ts";

type Timeline = {
  pause?: () => unknown;
  duration?: () => number;
  totalTime?: (time: number, quiet?: boolean) => unknown;
  seek?: (time: number, quiet?: boolean) => unknown;
};

type Scene = Window & {
  render?: (frame: Frame) => unknown;
  ready?: PromiseLike<unknown>;
  __timelines?: Record<string, Timeline>;
};

type State = { frame: HTMLIFrameElement; scene: Scene };

// How long a page has to put up what draws it, once it loaded.
const TIMELINES_MS = 3000;

/** A component that is an HTML page, drawn as any other: in a frame of its own, told each moment to show. */
export function pageModule(entry: string): ComponentModule {
  return {
    async setup({ root, width, height, params, component }: Context) {
      const url = component(entry);
      const answer = await fetch(url);
      if (!answer.ok) {
        throw new Error(`${entry} could not be loaded (${answer.status}).`);
      }
      const frame = document.createElement("iframe");
      frame.style.cssText = `display: block; width: ${width}px; height: ${height}px; border: 0; background: transparent; pointer-events: none`;
      frame.tabIndex = -1;
      // Written into the frame rather than loaded in it, so it has its params before its scripts run and is held to
      // the stage's own policy, which keeps it from other origins.
      frame.srcdoc = withParams(await answer.text(), url, params);
      const loaded = new Promise((resolve) =>
        frame.addEventListener("load", resolve, { once: true }),
      );
      root!.append(frame);
      await loaded;
      const scene = frame.contentWindow as Scene;
      await scene.ready;
      await until(() => scene.render !== undefined || hasTimelines(scene));
      await scene.ready;
      await scene.document.fonts.ready;
      if (!scene.render && !hasTimelines(scene)) {
        throw new Error(
          `${entry} has nothing to draw with. Give it a \`window.render(frame)\`, or put its GSAP timelines in \`window.__timelines\`.`,
        );
      }
      return { frame, scene } satisfies State;
    },
    render(moment, state) {
      const { scene } = state as State;
      if (scene.render) {
        return scene.render(moment);
      }
      for (const timeline of Object.values(scene.__timelines ?? {})) {
        const end = timeline.duration?.() ?? Infinity;
        const time = Math.min(Math.max(0, moment.t), end);
        timeline.pause?.();
        if (timeline.totalTime) {
          timeline.totalTime(time, true);
        } else {
          timeline.seek?.(time, true);
        }
      }
      return undefined;
    },
    dispose(state) {
      (state as State).frame.remove();
    },
  };
}

function withParams(
  html: string,
  url: string,
  params: Context["params"],
): string {
  // Closing tags are written so that a text with one in it cannot end the script.
  const json = JSON.stringify(params).replaceAll("<", "\\u003c");
  // HyperFrames has the timelines' object there before a scene's own scripts put theirs in it.
  const start = `<base href="${url}"><script>window.params = ${json}; window.__timelines = {}; parent.watchCanvases?.(window)</script>`;
  const head = /<head[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + start + html.slice(at);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return doctype + start + html.slice(doctype.length);
}

const hasTimelines = (scene: Scene) =>
  Object.keys(scene.__timelines ?? {}).length > 0;

async function until(there: () => boolean) {
  const end = performance.now() + TIMELINES_MS;
  while (!there() && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
