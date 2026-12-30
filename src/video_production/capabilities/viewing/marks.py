"""The frames a person marked, as pictures with the marks drawn on them, for whoever is told of them and cannot see the
app."""

from collections.abc import Callable
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from video_production.schemas import Mark, Reference, VideoPictures
from video_production.shared.documents import exact_rate, frame_at

# As the app draws them: this line, with white under it that has it show on any picture.
COLOR = "#e5352b"
UNDER = "#ffffff"
# How wide the line, the white, and the number's box are, for a picture this high.
OF_HEIGHT = 1080
LINE, HALO, BADGE = 6, 12, 40
HEAD_ANGLE, HEAD_LENGTH = 0.42, 34
QUALITY = 90


def draw_marks(
    references: list[Reference], fps: float, view: Callable[[str, list[float]], VideoPictures], folder: Path
) -> list[Path]:
    """Write the frame that each of `references` marks to `folder`, with its marks and their numbers, which go on from one
    to the next. `view` draws the frames of a sequence at some seconds, each as a picture of its own."""
    marked = [each for each in references if each.marks and each.sequence is not None and each.start is not None]
    drawn: dict[tuple[str, int], Path] = {}
    for sequence in dict.fromkeys(each.sequence or "" for each in marked):
        times = [each.start or 0 for each in marked if each.sequence == sequence]
        for picture in view(sequence, times).pictures:
            drawn[sequence, _frame(picture.frames[0].time or 0, fps)] = picture.file
    files, number = [], 1
    for index, each in enumerate(marked, 1):
        file = drawn.get((each.sequence or "", _frame(each.start or 0, fps)))
        if file is not None:
            files.append(folder / f"marked-{index}.jpg")
            _write(file, each.marks, number, files[-1])
        number += len(each.marks)
    return files


def _frame(time: float, fps: float) -> int:
    # The time of a frame that was drawn is rounded, so it goes by the frame that is nearest.
    return max(frame_at(time, fps), round(time * exact_rate(fps)))


def _write(file: Path, marks: list[Mark], first: int, output: Path) -> None:
    with Image.open(file) as opened:
        picture = opened.convert("RGB")
    draw = ImageDraw.Draw(picture)
    scale = min(picture.size) / OF_HEIGHT
    side = max(12, round(BADGE * scale))
    notes = 0
    for number, mark in enumerate(marks, first):
        points = [(x * picture.width, y * picture.height) for x, y in mark.points]
        if mark.shape == "note":
            # Nothing is drawn for it, so its number is in the frame's corner, beside those of the notes before it.
            _number(draw, number, [((notes + 0.5) * side, side / 2)], picture.size, side)
            notes += 1
        elif len(points) >= 2:
            for color, width in ((UNDER, HALO), (COLOR, LINE)):
                _line(draw, mark.shape, points, color, max(1, round(width * scale)), HEAD_LENGTH * scale)
            _number(draw, number, points, picture.size, side)
    picture.save(output, quality=QUALITY)


def _line(
    draw: ImageDraw.ImageDraw,
    shape: str,
    points: list[tuple[float, float]],
    color: str,
    width: int,
    head: float,
) -> None:
    # An outline goes inward from its bounds, so they are half of it further out than the middle of the line.
    left, top = min(x for x, _ in points) - width / 2, min(y for _, y in points) - width / 2
    right, bottom = max(x for x, _ in points) + width / 2, max(y for _, y in points) + width / 2
    match shape:
        case "box":
            draw.rectangle((left, top, right, bottom), outline=color, width=width)
        case "circle":
            draw.ellipse((left, top, right, bottom), outline=color, width=width)
        case "arrow":
            (from_x, from_y), (to_x, to_y) = points[0], points[-1]
            angle = math.atan2(to_y - from_y, to_x - from_x)
            wings = [
                (to_x - head * math.cos(angle + turn), to_y - head * math.sin(angle + turn))
                for turn in (HEAD_ANGLE, -HEAD_ANGLE)
            ]
            draw.line((points[0], points[-1]), fill=color, width=width)
            draw.line((wings[0], (to_x, to_y), wings[1]), fill=color, width=width, joint="curve")
        case _:
            draw.line(points, fill=color, width=width, joint="curve")


def _number(
    draw: ImageDraw.ImageDraw, number: int, points: list[tuple[float, float]], size: tuple[int, int], side: int
) -> None:
    """The mark's number in a box at its top left, or at the start of an arrow."""
    x, y = min(x for x, _ in points), min(y for _, y in points)
    left, top = max(0, min(size[0] - side, x - side / 2)), max(0, min(size[1] - side, y - side / 2))
    draw.rectangle((left, top, left + side, top + side), fill=COLOR, outline=UNDER, width=max(1, side // 14))
    font = ImageFont.load_default(side * 0.6)
    draw.text((left + side / 2, top + side / 2), str(number), fill=UNDER, font=font, anchor="mm")
