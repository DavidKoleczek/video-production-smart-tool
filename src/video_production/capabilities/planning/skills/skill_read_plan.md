`read-plan` prints a video's plan, which the user reads and changes in the app's Plan view. To change it, edit
`meta.plan` in the video's `video.json`, then run `check-video`.

```bash
video-production read-plan --video city-tour
```

```python
from video_production.lib import read_plan

read_plan(video="city-tour").plan.sections
```

## The plan

```json
{
  "meta": {
    "plan": {
      "sections": [
        {
          "id": "intro",
          "title": "Intro",
          "summary": "Hook the viewer with Ada at her desk before showing the city.",
          "duration": 4.5,
          "transitionOut": "Dissolve into the skyline.",
          "onScreenText": [
            {"id": "name", "at": "0:01", "text": "Ada Lovelace"}
          ],
          "narration": "[measured] I built my first engine when I was twelve.",
          "assets": [
            {
              "id": "interview",
              "asset": "assets/interview.mp4",
              "description": "Ada at her desk looking into the camera (0:13-0:18)."
            }
          ],
          "bullets": "- Open on Ada at her desk.\n- Bring in her name over the lower third at `0:01`."
        },
        {
          "id": "skyline",
          "title": "The city",
          "summary": "Show the city at dusk.",
          "transitionIn": "Dissolve from the desk.",
          "bullets": "- Hold wide on the skyline at dusk."
        }
      ]
    }
  }
}
```

- Fields at their defaults can be left out. `VideoPlan` in `schemas.py` has every one. A field that is not there is
  refused.
- `sections` are the parts of the video, in the order they play. Each section, on-screen text entry, and asset entry has
  a readable `id` that is unique in its list. Never change the id of one that is there.
- `title` is a short 1 to 4 word label, such as `Intro` or `Showing the map`.
- `summary` is a high-level description of what the section is about, in a short sentence or less.
- `duration` is the estimated length in seconds. Once a section is on the timeline, give it the time it takes there (or
  link a scene marker with `markerId`) so the app shows the existing cut for it. Without one, a section with `narration`
  is estimated from its words at `wpm` words a minute.
- `onScreenText` lists text shown on screen during the section: `id`, optional `at` timestamp within the section such as
  `0:00`, and `text`. Leave it out when the section shows no text.
- `narration` is the spoken narration or voice transcription as Markdown. What is not spoken goes in brackets, such as
  `[measured]` or `[short pause]`. Leave it out when there is no voice or narration.
- `assets` lists files or planned assets used in the section: `id`, optional `asset` path in the video's folder such as
  `assets/interview.mp4`, and `description` of what it is or which moment in it is used. Leave it out when none apply.
- `bullets` is a Markdown bullet list of everything that happens in the section, in order.
- `transitionIn` and `transitionOut` describe how the section enters and leaves, if anything specific. Leave them out
  when not needed.

## Writing one

- Write only what is needed, and lean on what the user gave you: their words, their files, their order. Leave optional
  fields out rather than writing filler.
- Rename or remove starter sections as you need.
- Leave what the user wrote as it is, unless they ask for something else.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `PlanView` returned): the plan with every field, and what the user changed.

## Result

Each section in order, with its estimated time span and what is written down for it. What the user changed since an
agent last worked on it comes last. Fails when the video has no plan, which `create-plan` starts.

```
2 sections, about 0:04.5

Intro (`intro`), 0:00.0 to 0:04.5
- Summary: Hook the viewer with Ada at her desk before showing the city.
- On-screen text:
  - `name` (0:01): Ada Lovelace
- Narration: [measured] I built my first engine when I was twelve.
- Assets:
  - `interview` (assets/interview.mp4): Ada at her desk looking into the camera (0:13-0:18).
- Section details:
  - Open on Ada at her desk.
  - Bring in her name over the lower third at `0:01`.
- Transition out: Dissolve into the skyline.
```
