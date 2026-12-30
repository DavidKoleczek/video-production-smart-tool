"""Pictures of several frames beside each other, each with when it is and what is in it written under it."""

import math
from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageDraw, ImageFont

# How long a side of a picture can be before those who show it to a model make it smaller.
SIDE = 2000
MOST_TILES = 24
GAP = 10
LABEL_HEIGHT = 30
LABEL_SIZE = 18
QUALITY = 90
# Neither black nor white, so the edge of a frame of either shows.
BEHIND = "#3a3a3a"
WHEN = "#ffffff"
WHAT = "#c4c4c4"


class Layout(NamedTuple):
    """How large each frame is, and how many go on a sheet."""

    width: int
    height: int
    columns: int
    rows: int


def layout_for(count: int, width: int, height: int, size: int | None = None) -> Layout:
    """How to lay out `count` frames that are `width` by `height`: as large as fits on one sheet, though never larger than
    they are, or with `size` pixels on their shorter side."""
    if size is not None:
        scale = size / min(width, height)
        wide, high = max(1, round(width * scale)), max(1, round(height * scale))
        columns = max(1, (SIDE - GAP) // (wide + GAP))
        rows = max(1, (SIDE - GAP) // (high + LABEL_HEIGHT + GAP))
        return Layout(wide, high, min(columns, count), rows)
    count = min(count, MOST_TILES)
    layouts = [_fitted(columns, math.ceil(count / columns), width, height) for columns in range(1, count + 1)]
    return max(layouts, key=lambda each: each.width)


def _fitted(columns: int, rows: int, width: int, height: int) -> Layout:
    across = (SIDE - GAP) / columns - GAP
    down = (SIDE - GAP) / rows - GAP - LABEL_HEIGHT
    scale = min(across / width, down / height, 1)
    return Layout(max(1, round(width * scale)), max(1, round(height * scale)), columns, rows)


def write_sheets(frames: list[Path], labels: list[tuple[str, str]], layout: Layout, folder: Path) -> list[Path]:
    """Write the pictures at `frames` on as many sheets as they take, each with when it is and what is in it from
    `labels`."""
    each = layout.columns * layout.rows
    sheets: list[Path] = []
    for start in range(0, len(frames), each):
        sheet = _sheet(frames[start : start + each], labels[start : start + each], layout)
        path = folder / f"sheet-{len(sheets) + 1}.jpg"
        sheet.save(path, quality=QUALITY, subsampling=0)
        sheets.append(path)
    return sheets


def _sheet(frames: list[Path], labels: list[tuple[str, str]], layout: Layout) -> Image.Image:
    across, down = layout.width + GAP, layout.height + LABEL_HEIGHT + GAP
    columns = min(layout.columns, len(frames))
    sheet = Image.new("RGB", (GAP + columns * across, GAP + math.ceil(len(frames) / columns) * down), BEHIND)
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(LABEL_SIZE)
    for index, (frame, (when, what)) in enumerate(zip(frames, labels, strict=True)):
        left, top = GAP + index % columns * across, GAP + index // columns * down
        with Image.open(frame) as opened:
            picture = opened.convert("RGBA")
        picture.thumbnail((layout.width, layout.height))
        # In the middle of its place, which one of another shape does not fill.
        at = (left + (layout.width - picture.width) // 2, top + (layout.height - picture.height) // 2)
        sheet.paste(picture, at, picture)
        middle = top + layout.height + LABEL_HEIGHT // 2
        draw.text((left, middle), when, WHEN, font, anchor="lm")
        space = font.getlength(f"{when}   ") if when else 0
        draw.text((left + space, middle), _cut(what, font, layout.width - space), WHAT, font, anchor="lm")
    return sheet


def _cut(text: str, font: ImageFont.FreeTypeFont | ImageFont.ImageFont, width: float) -> str:
    if font.getlength(text) <= width:
        return text
    while text and font.getlength(f"{text}...") > width:
        text = text[:-1]
    return f"{text}..." if text else ""
