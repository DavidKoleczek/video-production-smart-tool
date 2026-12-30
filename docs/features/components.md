# Components

Components draw titles, motion graphics, procedural scenes, picture effects, sound effects, and transitions. Built-in components use the same folder format as custom components, so any built-in component can be copied into a video and customized.

## Component scopes and refs

A component is a directory containing a `component.json` manifest and its entry file. A document references a component by `<scope>/<id>`, where `<id>` is the folder name (a lowercase hyphenated slug):

- `builtin/<id>`: Shipped with Video Production.
- `shared/<id>`: Stored in `<workspace>/.video-production/components/<id>/` and available to every video in the workspace.
- `local/<id>`: Stored in `<workspace>/.video-production/<video-id>/components/<id>/`, private to one video and tracked in its version snapshots.

Components with invalid folder names, missing or malformed `component.json`, or missing entry files remain visible in `list_components` with the error explained in `problem`.

Copying a component with `copy_component` duplicates it into the video's `local/` components under a new slug derived from `name` (or its existing title), leaving clips that reference the original unchanged.

## Built-in library

Video Production ships with 38 built-in components across four categories:

### Generators (`kind: "generator"`)

- Titles: `builtin/title`, `builtin/lower-third`, `builtin/caption`, `builtin/big-number`, `builtin/kinetic-words`, `builtin/typewriter`.
- Motion graphics: `builtin/bar-chart`, `builtin/callout`, `builtin/particles`.
- Shapes and backgrounds: `builtin/backdrop`, `builtin/shape`, `builtin/solid`.
- Animation: `builtin/exposure` (cel animation exposure sheet), `builtin/sprout` (walking/waving character).
- Planning: `builtin/placeholder` (shot placeholder before footage exists).

### Picture effects (`kind: "effect"`, `medium: "picture"`)

- Picture: `builtin/blur`, `builtin/color`, `builtin/letterbox`, `builtin/shadow`, `builtin/vignette`.
- Camera: `builtin/push-in`, `builtin/shake`.
- Texture: `builtin/grain`, `builtin/pixelate`, `builtin/scanlines`.

### Sound effects (`kind: "effect"`, `medium: "sound"`)

- Sound: `builtin/equalizer` (five-band EQ), `builtin/high-pass`, `builtin/low-pass`, `builtin/limiter`.

### Transitions (`kind: "transition"`)

- Plain: `builtin/dissolve`, `builtin/dip-to-color`, `builtin/wipe`.
- Moving: `builtin/push`, `builtin/slide`, `builtin/whip`, `builtin/zoom`.
- Expressive: `builtin/blur-dissolve`, `builtin/ink`, `builtin/iris`.

## Writing a custom component

A custom component is a folder under `components/<id>/` (in a video folder for `local/<id>` or in `.video-production/components/` for `shared/<id>`) containing `component.json` and an entry file. An open browser app reloads modified components within about a second.

### Manifest (`component.json`)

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
    { "id": "value", "label": "Value", "type": "number", "default": 100, "min": 0, "step": 1 },
    { "id": "color", "label": "Color", "type": "color", "default": "#ffffff" }
  ]
}
```

Manifest fields (extra fields are forbidden):

- `format`: Always `1`.
- `kind`: `generator`, `effect`, or `transition`.
- `medium`: `picture` (default) or `sound` (for audio effects).
- `title`: Display name shown in the library.
- `description`: Optional summary.
- `category`: Optional heading in the app's component library.
- `runtime`: `module` (default JavaScript module) or `page` (standalone HTML page in an iframe).
- `entry`: Entry file inside the component folder (default `index.js`).
- `duration`: Optional default duration in seconds when inserted onto a timeline.
- `params`: List of parameter definitions rendered as inspector controls. Each has `id` (`^[a-z][a-z0-9_]*$`), `label`, `type` (`number`, `text`, `bool`, `choice`, `color`, `asset`, `json`), and `default`. Optional fields include `description`, `group`, `animatable` (default `true`; applies to `number` and `color`), `unit`, `min`, `max`, `soft_min`, `soft_max`, `step`, `multiline`, `choices` (`{ value, label }`), and `accepts` (allowed `AssetKind` values for `asset` params).

### Module runtime (`runtime: "module"`)

A module component exports a default object implementing `setup(ctx)`, `render(frame, state)`, and optional `cues` and `dispose(state)`:

```javascript
export default {
  setup(ctx) {
    const number = document.createElement("div");
    number.style.cssText =
      "position:absolute;inset:0;display:grid;place-items:center;font:700 200px system-ui;font-variant-numeric:tabular-nums";
    ctx.root.append(number);
    return { number };
  },
  render(frame, { number }) {
    const counted = 1 - (1 - Math.min(1, frame.t / 1.5)) ** 3;
    number.textContent = Math.round(frame.params.value * counted).toLocaleString("en");
    number.style.color = frame.params.color;
  },
  cues: () => [{ id: "lands", at: 1.5, label: "Lands" }],
};
```

- Determinism: Output must depend solely on `frame` and `ctx`. Components must not rely on clocks, timers, `Math.random`, or CSS animations; `ctx.random()` in `setup` provides reproducible randomness derived from `ctx.seed`.
- `ctx` provides `width`, `height`, `fps`, `seed`, `random`, initial `params`, `asset(path)` (URL for a file in the video), and `component(path)` (URL for a file in the component folder).
- `frame` provides `t` (seconds from clip start), `duration`, `progress` (`0` to `1`), evaluated `params`, `width`, `height`, `fps`, and `playing`.
- Generators draw into `ctx.root` (sized to the canvas, transparent background).
- Picture effects apply styles to `ctx.element` and may draw overlays into `ctx.overlay`.
- Transitions style `ctx.from` and `ctx.to` (`to` layered above `from`; either may be `null` on single-sided transitions). At `progress` `0` only `from` is visible; at `1` only `to` is visible.
- `setup` may be `async`; rendering waits until it resolves. `dispose(state)` releases non-DOM resources when unmounted.

### Sound effects (`medium: "sound"`)

Sound effect components implement `setup(ctx)` instead of `render`. Using the Web Audio context `ctx.audio`, `setup` builds audio nodes and returns `{ input, output, controls }`, mapping each parameter ID in `controls` to its `AudioParam`. The engine automates those `AudioParam` values over time according to keyframes.

### Page runtime (`runtime: "page"`)

Setting `"runtime": "page"` and pointing `entry` at an HTML file runs a scene built with a framework that controls a full document. The page runs inside a nested iframe on the isolated stage origin:

- `window.params` is populated before page scripts execute.
- If `window.ready` is a Promise, rendering waits for it to resolve.
- On each frame, the stage calls `window.render(frame)`, or seeks every GSAP timeline in `window.__timelines` when `window.render` is not defined.

### Sandbox rules

Component code runs on the isolated stage origin with a Content Security Policy blocking all external network access and no build step. Third-party JavaScript libraries must be bundled directly inside the component folder and imported from local files.

## Python API

In `video_production.lib` (see [Library overview](../03-library.md) for `workspace` and `VideoProductionError`):

```python
def list_components(video: str | None = None, workspace: Path | None = None) -> ComponentLibrary: ...
def copy_component(
    video: str,
    ref: str,
    name: str | None = None,
    workspace: Path | None = None,
) -> Component: ...
```

- `list_components` returns `ComponentLibrary` (`components: list[Component]`). When `video` is omitted, returns `builtin/` and `shared/` components only; when `video` is given, includes `local/` components as well.
- `copy_component` returns the created `local/<id>` `Component`. Raises `no-such-component` if `ref` does not exist and `bad-component` if the source component has a `problem`.

## CLI

See [CLI overview](../04-cli.md) for `--workspace`, `--json`, and exit codes.

### `list-components`

Lists available components with their ref, kind, description, and parameters (key, type/range/choices, default, description). `video-production list-components --help` prints the condensed authoring guide.

```bash
video-production list-components [--video <id>] [--workspace <dir>] [--json]
```

### `copy-component`

Copies a component into a video and prints the ref of the copy, and then its folder.

```bash
video-production copy-component --video <id> --ref <ref> [--name <text>] [--workspace <dir>] [--json]
```

- `--video`: Video ID. Required.
- `--ref`: Component to copy, such as `builtin/title`. Required.
- `--name`: Title of the copy. Defaults to that of the original.

- `--video`: Include this video's `local/` components in addition to `builtin/` and `shared/`.
