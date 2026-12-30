"""The plan of a video: read it, find what is not right in it, and start one, from what is on the timeline or blank."""

from collections.abc import Callable
import re
from typing import Any, NamedTuple

from pydantic import ValidationError

from video_production.schemas import (
    Clip,
    Component,
    GeneratedContent,
    MediaContent,
    PlanAsset,
    PlanSection,
    PlanTextCue,
    PlanView,
    Problem,
    Sequence,
    SequenceContent,
    VideoDocument,
    VideoPlan,
    VideoProductionError,
)
from video_production.shared.documents import length_of
from video_production.shared.names import free_slug, slug
from video_production.shared.plans import PLAN, WHERE, parse_plan

VOICE = re.compile(r"voice|narrat|dialog|speech|microphone|\bvo\b", re.IGNORECASE)
# The params in which a component has the words it shows.
WORDS = ("text", "title", "subtitle", "name", "role", "detail")


def read_plan(document: VideoDocument, unseen: list[str]) -> PlanView:
    """The plan of a video. `unseen` is what no agent was told of."""
    try:
        plan = parse_plan(document)
    except ValidationError as error:
        problems = "\n".join(f"- {each.where}: {each.message}" for each in _shape_problems(error, document))
        raise VideoProductionError(
            f"The plan of the video is not right:\n{problems}\nFix each of them in `{WHERE}` of the document. "
            "`video-production read-plan --help` has the shape of one.",
            "bad-plan",
        ) from None
    if plan is None:
        raise VideoProductionError(
            "The video has no plan. `video-production create-plan` starts one, and `video-production read-plan --help` "
            "says how to write one.",
            "no-plan",
        )
    return PlanView(plan=plan, unseen=unseen)


def check_plan(document: VideoDocument, has_file: Callable[[str], bool]) -> list[Problem]:
    """What is not right in the plan of the video. None of it stops the video from playing or being exported."""
    try:
        plan = parse_plan(document)
    except ValidationError as error:
        return _shape_problems(error, document)
    if plan is None:
        return []
    found: list[tuple[str, str]] = []
    section_ids = [section.id for section in plan.sections]
    for id in _duplicates(section_ids):
        found.append((f"sections.{id}", "Another of the sections before it has this id. Give each its own."))
    for section in plan.sections:
        at = f"sections.{section.id}"
        for id in _duplicates([cue.id for cue in section.on_screen_text]):
            found.append(
                (f"{at}.onScreenText.{id}", "Another on-screen text entry before it has this id. Give each its own.")
            )
        for id in _duplicates([entry.id for entry in section.assets]):
            found.append((f"{at}.assets.{id}", "Another asset entry before it has this id. Give each its own."))
        for entry in section.assets:
            if entry.asset is not None and not has_file(entry.asset):
                found.append(
                    (f"{at}.assets.{entry.id}.asset", f"There is no file {entry.asset} in the video's folder.")
                )
    return [Problem(where=f"{WHERE}.{where}", message=message) for where, message in found]


def new_plan() -> VideoPlan:
    """A blank plan, with one starter section."""
    return VideoPlan(sections=[PlanSection(id="intro", title="Intro")])


def plan_from_timeline(document: VideoDocument, components: list[Component]) -> VideoPlan:
    """A plan that says what the video is now, with a section for each of its scenes, which are the markers that span
    some of it, or else for each clip at the bottom of the picture. It is a blank one when there is nothing in the
    video."""
    main = document.sequences.get(document.main)
    titles = {each.ref: each.title for each in components}
    parts = [] if main is None else _parts(main, document, titles)
    if main is None or not parts:
        return new_plan()
    sections = [_section(main, part, document, titles) for part in parts]
    return VideoPlan(sections=sections)


class _Part(NamedTuple):
    """A stretch of the main sequence that is a section of its own."""

    id: str
    title: str
    start: float
    end: float
    marker: str | None = None


def _parts(main: Sequence, document: VideoDocument, titles: dict[str, str]) -> list[_Part]:
    scenes = sorted((each.start, id) for id, each in main.markers.items() if each.duration > 0)
    if scenes:
        spans = [(id, main.markers[id]) for _, id in scenes]
        return [_Part(id, each.label or id, each.start, each.start + each.duration, id) for id, each in spans]
    used = {clip.track for clip in main.clips.values()}
    bottom = next((track.id for track in main.tracks if track.kind == "visual" and track.id in used), None)
    clips = sorted((clip.start, id) for id, clip in main.clips.items() if clip.track == bottom)
    # Up to where the next starts, so that the sections add up to the video.
    edges = [0.0, *(start for start, _ in clips[1:]), length_of(main)]
    return [
        _Part(id, _name(main.clips[id], document, titles), edges[index], edges[index + 1])
        for index, (_, id) in enumerate(clips)
        if edges[index + 1] > edges[index]
    ]


def _section(main: Sequence, part: _Part, document: VideoDocument, titles: dict[str, str]) -> PlanSection:
    """What the part shows and what is heard in it, as a plan section."""
    tracks = {track.id: track for track in main.tracks}
    during = {
        id: clip
        for id, clip in sorted(main.clips.items(), key=lambda item: item[1].start)
        if clip.track in tracks and clip.start < part.end - 0.01 and clip.start + clip.duration > part.start + 0.01
    }
    seen = {id: clip for id, clip in during.items() if tracks[clip.track].kind == "visual"}
    on_screen_text: list[PlanTextCue] = []
    used_cues: set[str] = set()
    for clip_id, clip in seen.items():
        text = _words(clip)
        if text:
            cue_id = free_slug(slug(clip_id, "text"), used_cues.__contains__)
            used_cues.add(cue_id)
            on_screen_text.append(PlanTextCue(id=cue_id, at=_cue_clock(max(0.0, clip.start - part.start)), text=text))

    assets: list[PlanAsset] = []
    seen_assets: set[str] = set()
    used_asset_ids: set[str] = set()
    for clip_id, clip in during.items():
        if isinstance(clip.content, MediaContent) and clip.content.asset not in seen_assets:
            seen_assets.add(clip.content.asset)
            asset_id = free_slug(slug(clip_id, "asset"), used_asset_ids.__contains__)
            used_asset_ids.add(asset_id)
            assets.append(PlanAsset(id=asset_id, asset=clip.content.asset, description=_name(clip, document, titles)))

    voice: list[str] = []
    sound: list[str] = []
    for clip_id, clip in during.items():
        if clip_id in seen:
            continue
        track = tracks[clip.track]
        (voice if VOICE.search(track.name or track.id) else sound).append(_name(clip, document, titles))

    bullets: list[str] = []
    for clip in seen.values():
        label = _name(clip, document, titles)
        note = clip.note.strip() if clip.note else ""
        bullets.append(f"- {label}: {note}" if note else f"- {label}")
    for clip_id, clip in during.items():
        if clip_id not in seen and clip.note and clip.note.strip():
            bullets.append(f"- {_name(clip, document, titles)}: {clip.note.strip()}")
    if sound:
        bullets.append(f"- Sound: {', '.join(sound)}")

    transition = next((each for each in main.transitions.values() if each.left in seen), None)
    return PlanSection(
        id=part.id,
        title=part.title,
        duration=round(part.end - part.start, 6),
        marker_id=part.marker,
        transition_out=titles.get(transition.component, transition.component) if transition else "",
        on_screen_text=on_screen_text,
        narration=f"[{', '.join(voice)}]" if voice else "",
        assets=assets,
        bullets="\n".join(bullets),
    )


def _name(clip: Clip, document: VideoDocument, titles: dict[str, str]) -> str:
    """What the app calls the clip."""
    if clip.name:
        return clip.name
    match clip.content:
        case MediaContent(asset=asset):
            return asset.rsplit("/", 1)[-1].rsplit(".", 1)[0]
        case GeneratedContent(component=component):
            return _words(clip) or titles.get(component, component.split("/", 1)[1])
        case SequenceContent(sequence=sequence):
            inside = document.sequences.get(sequence)
            return inside.name if inside is not None and inside.name else sequence


def _words(clip: Clip) -> str:
    """The words a component shows."""
    if not isinstance(clip.content, GeneratedContent):
        return ""
    said = (clip.content.params.get(key) for key in WORDS)
    return " - ".join(" ".join(each.split()) for each in said if isinstance(each, str) and each.strip())


def _cue_clock(seconds: float) -> str:
    rounded = max(0, round(seconds))
    return f"{rounded // 60}:{rounded % 60:02d}"


def _duplicates(ids: list[str]) -> list[str]:
    return list(dict.fromkeys(id for index, id in enumerate(ids) if id in ids[:index]))


def _shape_problems(error: ValidationError, document: VideoDocument) -> list[Problem]:
    """What pydantic found, each at its place in the document, with sections and their entries by their ids."""
    problems = []
    for each in error.errors():
        here: Any = document.meta[PLAN]
        parts = [WHERE]
        for part in each["loc"]:
            if isinstance(here, list) and isinstance(part, int):
                here = here[part] if part < len(here) else None
            else:
                here = here.get(part) if isinstance(here, dict) else None
            id = here.get("id") if isinstance(part, int) and isinstance(here, dict) else None
            parts.append(id if isinstance(id, str) and id else str(part))
        problems.append(Problem(where=".".join(parts), message=each["msg"]))
    return problems
