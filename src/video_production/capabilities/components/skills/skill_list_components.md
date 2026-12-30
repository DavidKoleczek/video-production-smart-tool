`list-components` lists what a video can be made with besides files: generators, which make a picture, such as a title or a
whole scene, effects, which change a picture or a sound, and transitions, which take one clip to the next.

```bash
video-production list-components --video city-tour
```

```python
from video_production.lib import copy_component, list_components

for component in list_components(video="city-tour").components:
    print(component.ref, component.kind, [parameter.id for parameter in component.params])
copy_component(video="city-tour", ref="builtin/title", name="Name card")  # to change it for this video
```

A document names a component by its ref. `builtin/<id>` comes with the tool, `shared/<id>` is in
`.video-production/components/<id>` for every video in the workspace, and `local/<id>` is in `components/<id>` in the
video's own folder.

## Writing a component

When none of them does what the video needs, write one, for anything code can draw. Start from the built-in nearest to it:
each is made the same way, and the folder of each is in `--json` as `directory`. Put yours in `components/<id>` in the
video's folder, with a `component.json` and its code. Its id is lowercase words joined by dashes.

```json
{
  "format": 1,
  "kind": "generator",
  "title": "Counter",
  "description": "A number that counts up to its value and stays there.",
  "category": "Data",
  "entry": "index.js",
  "duration": 3,
  "params": [
    {"id": "value", "label": "Value", "type": "number", "default": 100, "min": 0, "step": 1},
    {"id": "color", "label": "Color", "type": "color", "default": "#ffffff"}
  ]
}
```

```js
export default {
  // Builds what it needs once. May be async; nothing is drawn until it is done.
  setup(ctx) {
    const number = document.createElement("div");
    number.style.cssText =
      "position:absolute;inset:0;display:grid;place-items:center;font:700 200px system-ui;font-variant-numeric:tabular-nums";
    ctx.root.append(number);
    return { number };
  },
  // Draws exactly this moment, whichever came before it.
  render(frame, { number }) {
    const counted = 1 - (1 - Math.min(1, frame.t / 1.5)) ** 3;
    number.textContent = Math.round(frame.params.value * counted).toLocaleString("en");
    number.style.color = frame.params.color;
  },
  // Optional: the moments in it that matter, for the timeline to show and snap to.
  cues: () => [{ id: "lands", at: 1.5, label: "Lands" }],
};
```

- A picture depends on `frame` alone. The same moment is drawn again, out of order, and one frame at a time for an export,
  so use no clock, timer, `Math.random`, or CSS animation. `ctx.random()` in `setup` gives the same numbers each time.
- `frame` has `t`, seconds from the start, `duration`, `progress` from 0 to 1, `params` as they are at that moment, `width`,
  `height`, `fps`, and `playing`.
- `ctx` has `width`, `height`, `fps`, `seed`, `random`, `params` as they are at the start, `asset(path)`, a URL for a file of
  the video, and `component(path)`, a URL for a file in the component's folder.
- A generator draws in `ctx.root`, an element the size of the canvas. Size things from `ctx.width` and `ctx.height`, and
  leave its background clear so what is under it shows.
- An effect sets styles on `ctx.element`, which holds the picture, and draws over it in `ctx.overlay`.
- An effect on sound has `"medium": "sound"` in its manifest, and `setup` in place of `render`. From the Web Audio context
  `ctx.audio` it makes nodes, and returns `{ input, output, controls }`, where `controls` has an `AudioParam` for each
  param of the same name. The tool sets those over time, so give the param the unit its `AudioParam` takes.
- A transition sets styles on `ctx.from` and `ctx.to`, the two sides, with `to` above `from`. Either can be null, when
  nothing is on that side. At progress 0 only `from` shows, and at 1 only `to`.
- `dispose(state)` lets go of what `setup` took, when that is more than elements.
- There is no network and no build step. Import only files in the component's own folder, and copy a library into it to use
  one. Sound and footage are clips of their own.
- With `"runtime": "page"`, `entry` is an HTML page shown in a frame of its own, for a scene built with a library that takes
  over a page. The tool calls `window.render(frame)`, or without one seeks each GSAP timeline in `window.__timelines`, once
  `window.ready` resolves when there is one. `window.params` has the params before the page's scripts run.

`params` are what the user sets in the app. Each has an `id`, a `label`, a `type`, and a `default`. The types are `number`,
`text`, `bool`, `choice` with `choices` of a `value` and a `label`, `color` as `#rrggbb`, `asset` as a path, and `json`.
Numbers take `min`, `max`, `soft_min` and `soft_max` for the slider, `step`, and `unit`. Give what the user will want to
change a param, and no more. `ComponentManifest` in `schemas.py` has every field.

An open app draws a changed component again within a second or so. `view-video --clip <id> --fps 6` shows how it moves.

## Arguments

- `--video`: The id of the video, which `list-videos` prints, to list its own components too.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to the
  working directory.
- `--json` (library: the `ComponentLibrary` returned): the components as JSON instead of text, each with its folder and
  everything its manifest says.

## Result

One line per component: its ref, its kind, and what it is. Under it, one line for each thing to set in `params`: its key,
what it takes, and after the semicolon what it is when it is not set. A component that cannot be used says why.

```
- local/counter (generator): A number that counts up to its value and stays there.
    value (number; 100)
    color (color; "#ffffff")
```
