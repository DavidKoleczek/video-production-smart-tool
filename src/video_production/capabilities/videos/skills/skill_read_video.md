`read-video` prints a video's document. To edit the video, change its `video.json` with your own file tools, then run
`check-video`. An open app shows the change within a second or so, and keeps what the person changes meanwhile.

```bash
video-production read-video --video city-tour
video-production check-video --video city-tour
```

```python
from video_production.lib import read_video

video = read_video(video="city-tour")
video.document.sequences["main"].clips
```

## Before you edit

- `list-assets` has the files there are, with how long each is. `import-assets` brings more in.
- `list-references` has what the video is to be like or to draw on. No clip can play a reference, only a copy in `assets`.
- `list-components` has the titles, scenes, effects, and transitions there are, with what can be set on each. Its
  `--help` says how to write one.
- Run `save-version --if-changed` before starting edits so any unsaved work is captured as the start snapshot, and
  `save-version --if-changed --label "..."` once your edits pass `check-video` to mark the end of the change.
- `view-video` shows how the video looks, and `view-assets` what is in a file.

## The document

```json
{
  "format": 1,
  "title": "City tour",
  "canvas": {"width": 1920, "height": 1080, "background": "#000000"},
  "fps": 30,
  "sequences": {
    "main": {
      "tracks": [
        {"id": "video-1", "kind": "visual", "name": "Video"},
        {"id": "overlay", "kind": "visual", "name": "Overlay"},
        {"id": "voice", "kind": "audio", "name": "Voice"},
        {"id": "music", "kind": "audio", "name": "Music", "duck": {"under": ["voice"], "gain_db": -12}}
      ],
      "clips": {
        "interview": {
          "track": "video-1",
          "start": 0,
          "duration": 4.5,
          "content": {"type": "media", "asset": "assets/interview.mp4", "source_in": 12.4}
        },
        "skyline": {
          "track": "video-1",
          "start": 4.5,
          "duration": 3,
          "content": {"type": "media", "asset": "assets/skyline.mp4", "speed": 0.5},
          "layout": {"fit": "cover"},
          "sound": {"muted": true}
        },
        "title": {
          "track": "overlay",
          "start": 1,
          "duration": 3,
          "content": {"type": "generated", "component": "builtin/title", "params": {"text": "Ada Lovelace"}},
          "layout": {"opacity": {"$keys": [{"t": 0, "v": 0, "ease": "out"}, {"t": 0.4, "v": 1}]}},
          "note": "Comes in on her name"
        },
        "bed": {
          "track": "music",
          "start": 0,
          "duration": 7.5,
          "content": {"type": "media", "asset": "assets/bed.wav", "loop": true},
          "sound": {"gain_db": -14, "fade_in": 0.5, "fade_out": 2}
        }
      },
      "transitions": {
        "to-skyline": {"left": "interview", "right": "skyline", "duration": 0.8}
      },
      "markers": {
        "opening": {"start": 0, "duration": 4.5, "label": "Opening"}
      }
    }
  }
}
```

- Fields at their defaults are left out. The canvas is 1920 by 1080 and black, and the rate 30, unless it says so.
  `schemas.py` has every field, from `VideoDocument` down. A field that is not there is refused.
- Times are seconds. A clip plays from `start` up to `start + duration`. Put the edges of pictures on frames: a multiple
  of `1 / fps`, with up to 6 decimals.
- Clips, transitions, and markers have readable ids, in lowercase words joined by dashes. Never change the id of one that
  is there, since chats point at it.
- Two clips on one track never overlap. Put one on another track, or trim it.
- Visual tracks are listed from the bottom of the picture to the top, then the audio tracks.
- A clip's `content` is one of three. `media` plays a file from `source_in` seconds in it, and a video's own sound plays
  with it. `generated` is drawn by a component, with `params` for what differs from its defaults. `sequence` plays
  another of the video's sequences as one clip.
- `layout` places the picture: `x` and `y` are its center as fractions of the canvas, 0.5 in the middle, and `scale` 1
  fits it. `rotation` is degrees clockwise.
- A number in `layout`, `gain_db` and `pan` in `sound`, and a number or a color in `params` can change over the clip: give
  `{"$keys": [{"t": 0, "v": 0}, {"t": 1, "v": 1}]}` in its place. `t` is seconds from the clip's start. `ease` on a key is
  how the value goes from it to the next: `linear`, `hold`, `in`, `out`, `in-out`, or the four numbers of a CSS cubic
  Bezier.
- A transition sits on the cut between two clips that touch, and changes the length of neither. With only `right` it
  brings a clip in, and with only `left` it takes one out. Its `component` is `builtin/dissolve` unless it says another.
- `effects`, on a clip or a track, are `{"id", "component", "params"}`, applied in order. Those for sound come before
  the gain.
- `duck` on a track steps its sound down while clips play on the tracks in `under`.
- `into` on a track has its sound play through the audio track it names, whose gain and effects then go for all of it.
- Say why a clip is there in its `note`, for whoever edits it next.
- `meta.plan` is the video's plan. `read-plan --help` says how to write it.

Moving a clip leaves the others where they are. To make room or close a gap, move every later clip by the same amount, on
every track that should stay in time, and the markers.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `Video` returned): the revision, the folder, and the problems with the document, which has every
  field.

## Result

The document on stdout, as the file has it. The path of the file and each problem `check-video` finds are on stderr. A
document that does not have the shape of one fails, with each place that is not right.
