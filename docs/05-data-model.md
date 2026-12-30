# Data model

Video Production represents each video as a small set of files inside a single folder so that visual timeline editing in the app and text-based editing by an agent operate on the same source of truth.

All document models live in `src/video_production/schemas.py`. Running `video-production read-video --help` prints a compact guide to the document schema for agents.

## Document structure

Each video is defined by `video.json` in its folder. Fields equal to their defaults are omitted when saved, and unknown fields are rejected so typos fail immediately instead of being dropped.

```json
{
  "format": 1,
  "title": "Launch film",
  "canvas": { "width": 1920, "height": 1080 },
  "fps": 30,
  "sequences": {
    "main": {
      "tracks": [
        { "id": "video", "kind": "visual" },
        { "id": "overlay", "kind": "visual" },
        { "id": "music", "kind": "audio" }
      ],
      "clips": {
        "opening": {
          "track": "video",
          "start": 0,
          "duration": 4,
          "content": { "type": "media", "asset": "assets/harbor.mp4", "source_in": 12.4 }
        },
        "name": {
          "track": "overlay",
          "start": 1,
          "duration": 2.5,
          "content": { "type": "generated", "component": "builtin/title", "params": { "text": "Launch day" } },
          "layout": { "opacity": { "$keys": [{ "t": 0, "v": 0, "ease": "out" }, { "t": 0.4, "v": 1 }] } }
        }
      },
      "transitions": {
        "opening-to-crowd": { "left": "opening", "right": "crowd", "duration": 0.6, "component": "builtin/dissolve" }
      }
    }
  }
}
```

Core parts of `VideoDocument`:

- `format`: Always `1`.
- `title`: Display name of the video.
- `canvas`: Output resolution (`width` and `height` from 16 to 16384, default `1920` by `1080`) and `#rrggbb` `background` color (default `#000000`).
- `fps`: Frame rate from `1` to `240` (default `30`).
- `main`: ID of the primary sequence (default `"main"`).
- `sequences`: Map of sequence ID to `Sequence`. A clip in one sequence can play another sequence, enabling grouping and nesting.
- `meta`: Arbitrary JSON metadata map keyed by tool name.

Inside each `Sequence`:

- `tracks`: Ordered list of `Track` objects. Visual tracks are listed first from bottom layer to top layer, followed by audio tracks. Tracks carry `id`, `kind` (`visual` or `audio`), optional `name`, visibility/mute/solo/lock flags, `gain_db`, `duck` (automatic ducking under named tracks), `into` (audio bus routing to another audio track), timeline `height`, and `effects`.
- `clips`: Map of stable slug ID to `Clip`. Stable IDs let edits, merges, chat references, and version diffs refer to the same clip reliably.
- `transitions`: Map of ID to `Transition`, anchored to the cut between `left` and `right` clips (or only one side for an intro/outro transition) without altering either clip's duration.
- `markers`: Map of ID to `Marker` naming a single moment (`duration: 0`) or a span such as a scene (`duration > 0`).

The document's `meta` has anything else, by what it is for. `meta.plan` is the video's script or storyboard. See [Planning](features/planning.md).

Inside each `Clip`:

- Placement: `track`, `start` (seconds on the timeline), and `duration` (at least `0.001` seconds).
- `content`: One of three discriminated types:
  - `media`: Plays a file from `assets/` starting at `source_in`, with `speed`, `loop`, and optional `step`.
  - `generated`: Drawn by a `component` ref with `params`, `source_in`, optional `length`, deterministic `seed`, and optional `step`.
  - `sequence`: Plays another sequence in the same video from `source_in`.
- `layout`: Canvas placement shared across all content types: `x`, `y` (center as fractions of canvas width/height, default `0.5`), `scale`, `rotation` (degrees clockwise), `opacity`, `fit` (`contain`, `cover`, or `fill`), `crop` (top, right, bottom, left fractions), and `blend` mode.
- `sound`: Audio settings shared across all content types: `gain_db`, `pan` (`-1` to `1`), `fade_in`, `fade_out`, and `muted`.
- `effects`: Ordered list of `AppliedEffect` objects (`id`, `component`, `params`, `source_in`, `length`, `enabled`).
- Annotations: `name`, pastel `color` label, `enabled`, `note`, and `meta`.

### Keyframes and animation

Any numeric field in `layout`, `gain_db` and `pan` in `sound`, and any numeric or color component parameter can be either a constant or a keyframe list:

```json
{
  "$keys": [
    { "t": 0, "v": 0, "ease": "out" },
    { "t": 0.4, "v": 1 }
  ]
}
```

- `t` is measured in seconds from the clip's start.
- `ease` controls interpolation from a key to the next: `linear`, `hold`, `in`, `out`, `in-out`, or a four-number cubic Bezier tuple.

### Timing and frame rates

- All times are stored in seconds, rounded to six decimal places (microsecond precision) so edits from the app and Python produce identical values.
- The frame index at any time `t` is `floor(t * exact_rate(fps) + 0.5)`.
- Rounded NTSC rates (`23.976`, `29.97`, `47.952`, `59.94`, `119.88`) map to their exact `N * 1000 / 1001` rational rates when computing frames.

## Design decisions

- Seconds instead of frames: Changing a video's frame rate requires no rewriting of clip timestamps. Audio can be trimmed finer than a frame boundary, and ffmpeg, transcripts, and browser APIs all work in seconds. Visual edges align to frames during editing using the single frame rule above.
- Absolute starts instead of gap chains: Every clip carries its own `start` and `duration`. A clip can be understood in isolation, and a gap is empty time. Ripple edits (making room or closing gaps) are editor operations rather than structural constraints in the file format.
- Clip-bound transitions: Transitions name their `left` and `right` clips instead of storing independent timestamps, so moving clips never orphans transitions.
- Data timeline with code at the leaves: Representing the arrangement as declarative JSON allows both manual timeline dragging and automated edits without rewriting source code. Imperative code lives inside components, isolated to rendering individual clips, effects, and transitions.
- Native format instead of OpenTimelineIO: OpenTimelineIO targets interchange and lacks stable entity IDs, typed parameter schemas, and keyframe animation curves. Exporting to OTIO can be layered on top later without restricting the editing model.

## Rendering and component model

Different kinds of visual and audio material map to specific mechanisms in the document:

- Footage, still images, and audio recordings decode from files as `media` clips.
- Titles, motion graphics, charts, canvas, WebGL, and browser 3D scenes render live via `generated` clips using either the `module` runtime (JavaScript module) or `page` runtime (isolated HTML page).
- Hand-drawn or cel animation uses `generated` clips with `builtin/exposure`. Setting `step` on any clip holds frames at a lower picture rate (such as 12 pictures per second) while keeping layout motion smooth.
- Audio effects use components with `"medium": "sound"`, creating Web Audio nodes whose `AudioParam` controls animate through the same keyframe system.
- Offline renders from tools like Blender, Manim, or video generators are saved as files in `assets/` and placed as `media` clips.

Module components render purely from the `frame` object passed to `render(frame, state)` without wall-clock timers or non-deterministic randomness. The same timestamp always produces the same frame in any playback or scrubbing order. See [Components](features/components.md) for the full authoring interface.

## Versioning and concurrency

- Versions store normalized `video.json` and local `components/` files by SHA-256 content hash, keeping history compact and immutable. Assets and chats live outside version snapshots. See [Versions](features/versions.md).
- Concurrent edits between the browser app and external tools merge field-by-field and entity-by-entity against a common `base` document. See [Videos](features/videos.md).
