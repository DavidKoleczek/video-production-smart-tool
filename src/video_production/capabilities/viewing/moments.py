"""Which frames of a video to look at, so a few of them show all there is to see."""

from itertools import pairwise
from typing import NamedTuple

from video_production.schemas import Clip, Sequence
from video_production.shared.documents import frame_at

# From this far apart on, something can happen between two frames that neither shows.
SPARSE_SECONDS = 1.5
# A clip shorter than this is often a flash or a cut to black, which hides what is under it.
BRIEF_SECONDS = 0.5
# How many are taken of one clip when nobody says how many.
OF_A_CLIP = 8


class Span(NamedTuple):
    """The frames a clip is on screen for, up to and without `end`."""

    clip: str
    start: int
    end: int


def on_screen(sequence: Sequence, fps: float) -> list[Span]:
    """When each clip with a picture shows, from the bottom track to the top, and by when it starts on each."""
    shown = [track.id for track in sequence.tracks if track.kind == "visual" and not track.hidden]
    spans = [
        (shown.index(clip.track), _span(id, clip, fps)) for id, clip in sequence.clips.items() if clip.track in shown
    ]
    enabled = [(row, span) for row, span in spans if sequence.clips[span.clip].enabled]
    return [span for _, span in sorted(enabled, key=lambda each: (each[0], each[1].start))]


def clips_at(spans: list[Span], frame: int) -> list[str]:
    """The clips on screen in `frame`, from the bottom to the top."""
    return [span.clip for span in spans if span.start <= frame < span.end]


def sampled(spans: list[Span], first: int, end: int, fps: float, most: int) -> list[int]:
    """At most `most` frames from `first` up to `end`: one from the middle of each clip, more where a long time goes by
    without one, and those of brief clips only while there is room."""
    # The shortest first, since one in the middle of a short clip is often far enough into the long one under it.
    inside = sorted(
        (Span(clip, max(start, first), min(stop, end)) for clip, start, stop in spans if start < end and stop > first),
        key=lambda each: each.end - each.start,
    )
    brief = [span for span in inside if span.end - span.start < BRIEF_SECONDS * fps]
    chosen: list[int] = []
    for span in inside[len(brief) :]:
        if not _is_shown(span, chosen):
            chosen.append(_middle(span, brief))
    chosen = sorted(set(chosen)) or [(first + end) // 2]
    while len(chosen) > most:
        # The one that shows the least that those beside it do not.
        crowded = min(range(1, len(chosen) - 1), key=lambda index: chosen[index + 1] - chosen[index - 1])
        del chosen[crowded]
    while len(chosen) < most:
        after, before = max(pairwise([first, *chosen, end - 1]), key=lambda pair: pair[1] - pair[0])
        if before - after <= SPARSE_SECONDS * fps:
            break
        chosen = sorted({*chosen, (after + before) // 2})
    for span in brief:
        if len(chosen) < most and not _is_shown(span, chosen):
            chosen.append(_middle(span, []))
    return sorted(set(chosen))


def beside_cuts(spans: list[Span], first: int, end: int) -> list[int]:
    """The last frame before each moment from `first` up to `end` at which a clip starts or ends, and the first after."""
    cuts = {edge for span in spans for edge in (span.start, span.end) if first < edge < end}
    return sorted({frame for cut in cuts for frame in (cut - 1, cut)})


def spread(first: int, end: int, count: int = OF_A_CLIP) -> list[int]:
    """`count` frames as far apart as they can be, with the first and the last of those from `first` up to `end`."""
    last = end - 1
    if count == 1 or last <= first:
        return [first]
    return sorted({round(first + (last - first) * index / (count - 1)) for index in range(count)})


def _is_shown(span: Span, chosen: list[int]) -> bool:
    """Whether one of the `chosen` frames is well inside the clip, where it is neither coming nor going."""
    quarter = (span.end - span.start) // 4
    return any(span.start + quarter <= frame < span.end - quarter for frame in chosen)


def _middle(span: Span, brief: list[Span]) -> int:
    """The frame nearest to the middle of the clip that none of the `brief` ones is over."""
    middle = (span.start + span.end) // 2
    hidden = [each for each in brief if each.start < span.end and each.end > span.start]
    clear = [frame for frame in range(span.start, span.end) if not clips_at(hidden, frame)]
    return min(clear or [middle], key=lambda frame: abs(frame - middle))


def _span(id: str, clip: Clip, fps: float) -> Span:
    return Span(id, frame_at(clip.start, fps), frame_at(clip.start + clip.duration, fps))
