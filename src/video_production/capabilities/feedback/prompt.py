"""A message for an agent: what the person wrote, with everything they pointed at written out as exact facts, since the
agent sees neither the app nor the frame they drew on."""

import json
from pathlib import Path

from video_production.capabilities.feedback.feedback import chat_named, read_chats
from video_production.schemas import (
    AppliedEffect,
    Clip,
    GeneratedContent,
    Keys,
    Mark,
    MediaContent,
    Message,
    Prompt,
    Reference,
    Sequence,
    SequenceContent,
    Transition,
    VideoDocument,
    VideoProductionError,
)
from video_production.shared.documents import frame_at, length_of, read_document, tidy
from video_production.shared.links import located
from video_production.shared.names import within
from video_production.shared.store import DOCUMENT, REFERENCES_FOLDER, video_directory

# Longer values are read in the document.
VALUE_LENGTH = 200


def read_prompt(video: str, chat: str, message: str, workspace: Path | None = None) -> Prompt:
    """The message `message` of the chat, to give to an agent."""
    directory = video_directory(video, workspace)
    found = chat_named(read_chats(video, workspace), chat)
    for each in found.messages:
        if each.id == message:
            return Prompt(text=_written_out(each, directory))
    raise VideoProductionError(f"There is no message {message!r} in the chat {found.title!r}.", "no-such-message")


def _written_out(message: Message, directory: Path) -> str:
    document = read_document(directory).document
    said = said_in(message)
    lines = [said, ""] if said else []
    canvas, length = document.canvas, length_of(document.sequences.get(document.main))
    lines.append(
        f'This is about the video "{document.title}": {canvas.width} by {canvas.height}, {_number(document.fps)} frames a '
        f"second, {_seconds(length)} long."
    )
    lines.append(f"Its folder is {directory}, and {DOCUMENT} there is the video. Paths of files are in that folder.")
    lines.append(
        "`video-production read-video --help` says how to edit it. Run `video-production save-version --video "
        f"{directory.name} --if-changed` before editing and again with `--label` once done."
    )
    if message.references:
        lines += ["", "What it points at:", "", pointed_at(message.references, directory)]
    return "\n".join(lines)


def said_in(message: Message) -> str:
    """What the message says, also when that is only written at its marks."""
    said = message.text.strip()
    if not said and any(mark.note.strip() for reference in message.references for mark in reference.marks):
        return "Make the changes written at the marks."
    return said


def pointed_at(references: list[Reference], directory: Path) -> str:
    """What `references` are to, as a list of what there is to know of each in the video in `directory` as it is now."""
    kept = read_document(directory)
    lines: list[str] = []
    # Only marks have numbers, since those are the ones the person sees and may write of.
    marks = 0
    for reference in references:
        facts = [*_facts(reference, kept.document, directory), *_mark_facts(reference.marks, marks + 1)]
        marks += len(reference.marks)
        lines.append(f"- {facts[0]}")
        lines += [f"  - {fact}" for fact in facts[1:]]
    if any(mark.shape != "note" for reference in references for mark in reference.marks):
        lines += ["", "Marks were drawn on the frame, and are placed by how far they are from its left and its top."]
    if any(each.revision is not None and each.revision != kept.revision for each in references):
        lines += ["", "The video changed since some of this was pointed at. What is above is how it is now."]
    return "\n".join(lines)


def _facts(reference: Reference, document: VideoDocument, directory: Path) -> list[str]:
    """What the reference is, then what there is to know of it."""
    sequence_id = reference.sequence or document.main
    sequence = document.sequences.get(sequence_id)
    inside = f" in the sequence `{sequence_id}`"
    fps = document.fps
    match reference.kind:
        case "clip":
            clip = sequence.clips.get(reference.id or "") if sequence else None
            if clip is None:
                facts = [_gone("clip", reference, inside)]
            else:
                facts = [f"The clip `{reference.id}`{_called(clip.name)} on the track `{clip.track}`{inside}."]
                facts += _clip_facts(clip, fps)
        case "transition":
            transition = sequence.transitions.get(reference.id or "") if sequence else None
            if sequence is None or transition is None:
                facts = [_gone("transition", reference, inside)]
            else:
                facts = [f"The transition `{reference.id}`{inside}.", *_transition_facts(transition, sequence, fps)]
        case "track":
            track = next((each for each in sequence.tracks if each.id == reference.id), None) if sequence else None
            if sequence is None or track is None:
                facts = [_gone("track", reference, inside)]
            else:
                clips = [id for id, clip in sequence.clips.items() if clip.track == track.id]
                facts = [
                    f"The {track.kind} track `{track.id}`{_called(track.name)}{inside}.",
                    f"Its clips: {', '.join(f'`{id}`' for id in clips) or 'none'}.",
                    *_effect_facts(track.effects),
                ]
        case "marker":
            marker = sequence.markers.get(reference.id or "") if sequence else None
            if marker is None:
                facts = [_gone("marker", reference, inside)]
            else:
                facts = [f"The marker `{reference.id}`{_called(marker.label)}{inside}."]
                facts.append(_when(marker.start, marker.start + marker.duration, fps))
        case "asset" if within(reference.id or "", REFERENCES_FOLDER):
            # By its whole path, since one in a linked folder is not in the video's.
            root, inside = located(reference.id or "", directory)
            facts = [f"The reference {root / inside}, which is not part of the video."]
        case "asset":
            facts = [f"The file {reference.id}."]
            facts.append(f"It is played by {_playing(document, reference.id or '')}.")
        case "moment":
            facts = [f"A moment{inside}: {_moment(reference.start or 0, fps)}."]
            facts += _on_screen(sequence, reference.start or 0)
        case "range":
            facts = [f"A stretch{inside}.", _when(reference.start or 0, reference.end or 0, fps)]
    if reference.marks and reference.kind != "moment" and reference.start is not None:
        facts.append(f"It is marked on the frame at {_moment(reference.start, fps)}.")
        facts += _on_screen(sequence, reference.start)
    return facts


def _mark_facts(marks: list[Mark], first: int) -> list[str]:
    """Each mark with its number, the first of them `first`: where it is, and what was written at it."""
    facts = []
    for number, mark in enumerate(marks, first):
        # Lines after the first stay in the fact they are of.
        note = mark.note.strip().replace("\n", "\n    ")
        facts.append(f"Mark {number}, {_mark(mark)}{f': {note}' if note else '.'}")
    return facts


def _clip_facts(clip: Clip, fps: float) -> list[str]:
    facts = [_when(clip.start, clip.start + clip.duration, fps)]
    match clip.content:
        case MediaContent(asset=asset, source_in=source_in, speed=speed):
            speed_said = "" if speed == 1 else f" at {_number(speed)} times its speed"
            end = source_in + clip.duration * speed
            facts.append(f"It plays {asset} from {_seconds(source_in)} to {_seconds(end)} in the file{speed_said}.")
        case GeneratedContent(component=component, params=params):
            facts.append(f"It is drawn by the component `{component}`{_params(params)}.")
        case SequenceContent(sequence=sequence, source_in=source_in):
            facts.append(f"It plays the sequence `{sequence}` from {_seconds(source_in)} in it.")
    if clip.note:
        facts.append(f"Its note: {clip.note}")
    return [*facts, *_effect_facts(clip.effects)]


def _transition_facts(transition: Transition, sequence: Sequence, fps: float) -> list[str]:
    left = sequence.clips.get(transition.left or "")
    right = sequence.clips.get(transition.right or "")
    if transition.left and transition.right:
        between = f"It is on the cut between the clips `{transition.left}` and `{transition.right}`"
    elif transition.right:
        between = f"It brings in the clip `{transition.right}`"
    else:
        between = f"It takes out the clip `{transition.left}`"
    cut = left.start + left.duration if left else right.start if right else None
    at = "" if cut is None else f", at {_moment(cut, fps)}"
    return [
        f"{between}{at}, and takes {_seconds(transition.duration)}.",
        f"It is drawn by the component `{transition.component}`{_params(transition.params)}.",
    ]


def _effect_facts(effects: list[AppliedEffect]) -> list[str]:
    return [
        f"It has the effect `{effect.id}`, the component `{effect.component}`{_params(effect.params)}."
        for effect in effects
    ]


def _on_screen(sequence: Sequence | None, time: float) -> list[str]:
    """The clips there are at `time`, for something the person pointed at in the picture and not on the timeline."""
    if sequence is None:
        return []
    visual = [track.id for track in sequence.tracks if track.kind == "visual"]
    clips = [
        (visual.index(clip.track), id)
        for id, clip in sequence.clips.items()
        if clip.track in visual and clip.start <= time < clip.start + clip.duration
    ]
    if not clips:
        return ["No clip is on screen then."]
    return [f"On screen then, from the bottom to the top: {', '.join(f'`{id}`' for _, id in sorted(clips))}."]


def _playing(document: VideoDocument, asset: str) -> str:
    clips = [
        f"the clip `{clip_id}` in the sequence `{id}`"
        for id, sequence in document.sequences.items()
        for clip_id, clip in sequence.clips.items()
        if isinstance(clip.content, MediaContent) and clip.content.asset == asset
    ]
    return ", ".join(clips) or "no clip"


def _params(params: dict) -> str:
    if not params:
        return ", with its defaults"
    said = []
    for id, value in params.items():
        data = value.model_dump(mode="json", by_alias=True, exclude_defaults=True) if isinstance(value, Keys) else value
        text = json.dumps(tidy(data), ensure_ascii=False)
        said.append(f"{id} {text if len(text) <= VALUE_LENGTH else 'as the document has it'}")
    return f", with {', '.join(said)}"


def _mark(mark: Mark) -> str:
    """A mark in words, for a reader who has the frame's size and not the picture."""
    if mark.shape == "note":
        return "on the whole frame"
    if mark.shape == "arrow" and len(mark.points) >= 2:
        return f"an arrow from {_point(*mark.points[0])} pointing at {_point(*mark.points[-1])}"
    across, down = [x for x, _ in mark.points] or [0.0], [y for _, y in mark.points] or [0.0]
    name = "drawing" if mark.shape == "sketch" else mark.shape
    return f"a {name} from {_point(min(across), min(down))} to {_point(max(across), max(down))}"


def _point(across: float, down: float) -> str:
    return f"{round(across * 100)}%, {round(down * 100)}%"


def _called(name: str | None) -> str:
    return f', called "{name}",' if name else ""


def _gone(what: str, reference: Reference, inside: str) -> str:
    return f'The {what} `{reference.id}`, which was called "{reference.label}" and is no longer{inside}.'


def _when(start: float, end: float, fps: float) -> str:
    if end <= start:
        return f"At {_moment(start, fps)}."
    frames = f"frames {frame_at(start, fps)} up to {frame_at(end, fps)}"
    return f"From {_seconds(start)} to {_seconds(end)} on the timeline, {frames}."


def _moment(time: float, fps: float) -> str:
    return f"{_seconds(time)}, frame {frame_at(time, fps)}"


def _seconds(time: float) -> str:
    return f"{_number(round(time, 3))} s"


def _number(value: float) -> str:
    return f"{value:g}" if abs(value) < 1000 else f"{round(value, 3)}"
