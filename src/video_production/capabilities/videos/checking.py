"""Check that a document holds together: what pydantic cannot see, since it is between its parts or outside it."""

from collections.abc import Callable, Iterator
from typing import NamedTuple

from video_production.schemas import (
    AppliedEffect,
    Clip,
    Component,
    ComponentKind,
    GeneratedContent,
    MediaContent,
    Problem,
    Sequence,
    SequenceContent,
    Track,
    Transition,
    VideoDocument,
)
from video_production.shared.documents import frame_at
from video_production.shared.names import within
from video_production.shared.store import REFERENCES_FOLDER


class Around(NamedTuple):
    """What a document is checked against."""

    components: dict[str, Component]
    has_file: Callable[[str], bool]


def check_document(document: VideoDocument, around: Around) -> list[Problem]:
    """What does not hold together in the document, each with its place in it. None of it stops the video from
    opening."""
    return [Problem(where=where, message=message) for where, message in _document(document, around)]


type Found = Iterator[tuple[str, str]]


def _document(document: VideoDocument, around: Around) -> Found:
    if document.main not in document.sequences:
        yield "main", f"There is no sequence '{document.main}'. {_known('sequences', document.sequences)}"
    for id, sequence in document.sequences.items():
        at = f"sequences.{id}"
        yield from _tracks(sequence, at, around)
        for clip_id, clip in sequence.clips.items():
            yield from _clip(clip, f"{at}.clips.{clip_id}", sequence, document, around)
        yield from _overlaps(sequence, at, document.fps)
        for transition_id, transition in sequence.transitions.items():
            yield from _transition(transition, f"{at}.transitions.{transition_id}", sequence, document.fps, around)
    yield from _loops(document)


def _tracks(sequence: Sequence, at: str, around: Around) -> Found:
    ids = [track.id for track in sequence.tracks]
    seen_audio = False
    for index, track in enumerate(sequence.tracks):
        where = f"{at}.tracks.{track.id}"
        if track.id in ids[:index]:
            yield where, "Another track before it has this id. Give each track its own."
        if track.kind == "visual" and seen_audio:
            yield where, "It is a visual track after an audio one. List the visual tracks first, then the audio tracks."
        seen_audio = seen_audio or track.kind == "audio"
        for under in track.duck.under if track.duck else []:
            if under not in ids:
                yield f"{where}.duck.under", f"There is no track '{under}'. {_known('tracks', ids)}"
            elif under == track.id:
                yield f"{where}.duck.under", "A track cannot step down under itself. Name the tracks it makes room for."
        yield from _into(track, sequence, where)
        yield from _effects(track.effects, where, around)


def _into(track: Track, sequence: Sequence, at: str) -> Found:
    """What is wrong with where a track's sound goes."""
    goes = {each.id: each.into for each in sequence.tracks if each.kind == "audio"}
    if track.into is None:
        return
    if track.into not in goes:
        known = _known("audio tracks", goes)
        yield f"{at}.into", f"There is no audio track '{track.into}'. {known}"
        return
    passed: set[str] = set()
    after: str | None = track.into
    while after is not None and after not in passed:
        passed.add(after)
        after = goes.get(after)
    if track.id in passed:
        yield f"{at}.into", "Its sound would go round without end. Leave `into` out of one of the tracks."


def _clip(clip: Clip, at: str, sequence: Sequence, document: VideoDocument, around: Around) -> Found:
    track = next((each for each in sequence.tracks if each.id == clip.track), None)
    if track is None:
        known = _known("tracks", [each.id for each in sequence.tracks])
        yield f"{at}.track", f"There is no track '{clip.track}'. {known}"
    content = clip.content
    match content:
        case MediaContent():
            if within(content.asset, REFERENCES_FOLDER):
                message = (
                    f"{content.asset} is a reference, and references are not part of the video. Copy it in with "
                    "`video-production import-assets`, and name the copy."
                )
                yield f"{at}.content.asset", message
            elif not around.has_file(content.asset):
                message = (
                    f"There is no file {content.asset} in the video's folder. Put it there, or name one that "
                    "`video-production list-assets` lists."
                )
                yield f"{at}.content.asset", message
        case GeneratedContent():
            if track is not None and track.kind == "audio":
                yield f"{at}.track", f"It makes a picture, and '{track.id}' is an audio track. Put it on a visual one."
            yield from _component(content.component, "generator", content.params, f"{at}.content", around)
        case SequenceContent():
            if content.sequence not in document.sequences:
                known = _known("sequences", document.sequences)
                yield f"{at}.content.sequence", f"There is no sequence '{content.sequence}'. {known}"
    yield from _effects(clip.effects, at, around)


def _effects(effects: list[AppliedEffect], at: str, around: Around) -> Found:
    ids = [effect.id for effect in effects]
    for index, effect in enumerate(effects):
        where = f"{at}.effects.{effect.id}"
        if effect.id in ids[:index]:
            yield where, "Another effect before it has this id. Give each effect its own."
        yield from _component(effect.component, "effect", effect.params, where, around)


def _component(ref: str, kind: ComponentKind, params: dict, at: str, around: Around) -> Found:
    component = around.components.get(ref)
    if component is None:
        source = ref.split("/", 1)[0]
        known = _known(f"{source} components", [each for each in around.components if each.startswith(f"{source}/")])
        yield f"{at}.component", f"There is no component {ref}. {known}"
    elif component.problem is not None:
        yield f"{at}.component", f"The component {ref} cannot be used: {component.problem}"
    elif component.kind != kind:
        article = "an" if kind == "effect" else "a"
        yield (
            f"{at}.component",
            f"The component {ref} is of the kind {component.kind}, and this takes {article} {kind}.",
        )
    else:
        known = [parameter.id for parameter in component.params]
        for param in params:
            if param not in known:
                yield f"{at}.params.{param}", f"{ref} has no param '{param}'. {_known('params', known)}"


def _overlaps(sequence: Sequence, at: str, fps: float) -> Found:
    """The clips that share a frame with one before them on their track."""
    # The clip that reaches furthest on each track so far, and the frame it ends at.
    furthest: dict[str, tuple[int, str]] = {}
    for id, clip in sorted(sequence.clips.items(), key=lambda item: (item[1].start, item[0])):
        start, end = frame_at(clip.start, fps), frame_at(clip.start + clip.duration, fps)
        reached, before = furthest.get(clip.track, (0, ""))
        count = min(reached, end) - start
        if before and count > 0:
            frames = "1 frame" if count == 1 else f"{count} frames"
            message = (
                f"It overlaps '{before}' by {frames} on the track '{clip.track}'. Move or trim one of them, or put it "
                "on another track."
            )
            yield f"{at}.clips.{id}.start", message
        if not before or end > reached:
            furthest[clip.track] = (end, id)


def _transition(transition: Transition, at: str, sequence: Sequence, fps: float, around: Around) -> Found:
    sides = {"left": transition.left, "right": transition.right}
    named = {side: id for side, id in sides.items() if id is not None}
    if not named:
        yield at, "It names no clip. Set `left`, the clip before the cut, or `right`, the clip after it, or both."
    missing = {side: id for side, id in named.items() if id not in sequence.clips}
    for side, id in missing.items():
        yield f"{at}.{side}", f"There is no clip '{id}'. Name one of the sequence's clips, or remove the transition."
    if transition.left is not None and transition.right is not None and not missing:
        left, right = sequence.clips[transition.left], sequence.clips[transition.right]
        if left.track != right.track or frame_at(left.start + left.duration, fps) != frame_at(right.start, fps):
            message = (
                f"'{transition.left}' and '{transition.right}' do not touch. Have one end where the other starts, on "
                "the same track, or remove the transition."
            )
            yield at, message
    yield from _component(transition.component, "transition", transition.params, at, around)


def _loops(document: VideoDocument) -> Found:
    """The clips through which a sequence plays itself."""
    inside = {
        id: {
            clip_id: clip.content.sequence
            for clip_id, clip in sequence.clips.items()
            if isinstance(clip.content, SequenceContent)
        }
        for id, sequence in document.sequences.items()
    }

    def reached(start: str) -> set[str]:
        found, waiting = set(), [start]
        while waiting:
            id = waiting.pop()
            if id not in found:
                found.add(id)
                waiting.extend(inside.get(id, {}).values())
        return found

    for id, clips in inside.items():
        for clip_id, played in clips.items():
            if id in reached(played):
                yield (
                    f"sequences.{id}.clips.{clip_id}.content.sequence",
                    f"'{played}' contains '{id}', so it would play itself without end. Name another sequence.",
                )


def _known(what: str, ids: list[str] | dict) -> str:
    return f"The {what} are: {', '.join(ids)}." if ids else f"There are no {what}."
