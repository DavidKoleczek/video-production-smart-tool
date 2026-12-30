from pathlib import Path

from conftest import add_clip, change
import pytest

from video_production import lib
from video_production.schemas import (
    AppliedEffect,
    GeneratedContent,
    Key,
    Keys,
    Mark,
    Marker,
    Reference,
    Transition,
    VideoDocument,
    VideoProductionError,
)


def test_a_chat_starts_with_its_first_message_and_the_one_written_in_last_is_first(tmp_path: Path, video: str) -> None:
    long = "Make the opening quicker, since nobody waits that long for the title to come in\nThanks"
    first = lib.send_message(video, long, workspace=tmp_path).chats[0]
    second = lib.send_message(video, "Add rain", workspace=tmp_path).chats[0]

    chats = lib.send_message(video, "And cut the end", chat=first.id, workspace=tmp_path).chats

    assert first.title == "Make the opening quicker, since nobody waits that long for..."
    assert [chat.id for chat in chats] == [first.id, second.id]
    assert [message.text for message in chats[0].messages] == [long, "And cut the end"]
    assert lib.read_chats(video, tmp_path).chats == chats
    assert [chat.id for chat in lib.delete_chat(video, first.id, tmp_path).chats] == [second.id]
    with pytest.raises(VideoProductionError) as gone:
        lib.send_message(video, "Hello?", chat=first.id, workspace=tmp_path)
    assert gone.value.reason == "no-such-chat"
    with pytest.raises(VideoProductionError) as empty:
        lib.send_message(video, " ", workspace=tmp_path)
    assert empty.value.reason == "empty-message"


def test_chats_stay_when_a_version_is_gone_back_to(tmp_path: Path, video: str) -> None:
    chats = lib.send_message(video, "Too loud", workspace=tmp_path)
    change(video, tmp_path, lambda document: setattr(document, "title", "Other"))

    lib.restore_version(video, "v1", workspace=tmp_path)

    assert lib.read_chats(video, tmp_path) == chats


def test_marks_with_notes_need_no_words(tmp_path: Path, video: str) -> None:
    marks = [
        Mark(shape="circle", points=[(0.1, 0.1), (0.2, 0.2)]),
        Mark(shape="circle", points=[(0.4, 0.4), (0.5, 0.5)], note="Larger\nand slower"),
    ]
    frame = Reference(kind="moment", sequence="main", start=1, label="0:01:00", marks=marks)

    [chat] = lib.send_message(video, "", references=[frame], workspace=tmp_path).chats
    text = lib.read_prompt(video, chat.id, chat.messages[0].id, tmp_path).text

    assert chat.title == "Larger"
    assert text.startswith("Make the changes written at the marks.\n\n")
    assert "  - Mark 1, a circle from 10%, 10% to 20%, 20%.\n" in text
    assert "  - Mark 2, a circle from 40%, 40% to 50%, 50%: Larger\n    and slower\n" in text


def test_a_note_is_about_the_whole_frame(tmp_path: Path, video: str) -> None:
    note = Mark(shape="note", note="Fade out here")
    frame = Reference(kind="moment", sequence="main", start=1, label="0:01:00", marks=[note])

    [chat] = lib.send_message(video, "", references=[frame], workspace=tmp_path).chats
    text = lib.read_prompt(video, chat.id, chat.messages[0].id, tmp_path).text

    assert chat.title == "Fade out here"
    assert "  - Mark 1, on the whole frame: Fade out here" in text
    assert "Marks were drawn" not in text


def test_what_was_said_is_never_written_over_when_it_cannot_be_read(tmp_path: Path, video: str) -> None:
    path = tmp_path / ".video-production" / video / ".agents" / "chats.json"
    path.write_text("{", encoding="utf-8")

    with pytest.raises(VideoProductionError) as failure:
        lib.send_message(video, "Hello", workspace=tmp_path)

    assert failure.value.reason == "bad-feedback"
    assert path.read_text(encoding="utf-8") == "{"


def test_a_prompt_has_everything_a_message_points_at_written_out(tmp_path: Path, video: str) -> None:
    def fill(document: VideoDocument) -> None:
        interview = add_clip(document, "interview", 2.5, 4.5)
        interview.content = interview.content.model_copy(update={"source_in": 12.4, "speed": 2.0})
        interview.name = "Interview"
        interview.effects = [AppliedEffect(id="blur", component="builtin/blur", params={"amount": 4})]
        add_clip(document, "skyline", 7, 3)
        card = add_clip(document, "card", 3, 3, track="overlay")
        fade = Keys(keys=[Key(t=0, v=0), Key(t=1, v=1)])
        card.content = GeneratedContent(
            type="generated", component="builtin/title", params={"text": "Ada", "size": fade}
        )
        main = document.sequences["main"]
        main.transitions["cut"] = Transition(left="interview", right="skyline", duration=0.8)
        main.markers["opening"] = Marker(start=0, duration=7, label="Opening")

    change(video, tmp_path, fill)
    box = Mark(shape="box", points=[(0.4, 0.6), (0.1, 0.25)], note="Blur this")
    arrow = Mark(shape="arrow", points=[(0, 0), (0.5, 0.333)])
    references = [
        Reference(kind="moment", start=3.5, label="3.5 s", marks=[box, arrow], revision="old"),
        Reference(kind="clip", id="interview", label="Interview", start=4.2, marks=[box]),
        Reference(kind="clip", id="card", label="Ada"),
        Reference(kind="transition", id="cut", label="Dissolve"),
        Reference(kind="track", id="overlay", label="Overlay"),
        Reference(kind="marker", id="opening", label="Opening"),
        Reference(kind="asset", id="assets/city.mp4", label="city.mp4"),
        Reference(kind="moment", start=6.5, label="6.5 s"),
        Reference(kind="range", start=1, end=2, label="1 to 2 s"),
        Reference(kind="clip", id="gone", label="Old title"),
    ]
    chat = lib.send_message(video, "Slower here", references=references, workspace=tmp_path).chats[0]

    text = lib.read_prompt(video, chat.id, chat.messages[0].id, tmp_path).text

    folder = tmp_path / ".video-production" / video
    assert (
        text
        == f"""Slower here

This is about the video "City tour": 1920 by 1080, 30 frames a second, 10 s long.
Its folder is {folder}, and video.json there is the video. Paths of files are in that folder.
`video-production read-video --help` says how to edit it. Run `video-production save-version --video {video} --if-changed` before editing and again with `--label` once done.

What it points at:

- A moment in the sequence `main`: 3.5 s, frame 105.
  - On screen then, from the bottom to the top: `interview`, `card`.
  - Mark 1, a box from 10%, 25% to 40%, 60%: Blur this
  - Mark 2, an arrow from 0%, 0% pointing at 50%, 33%.
- The clip `interview`, called "Interview", on the track `video-1` in the sequence `main`.
  - From 2.5 s to 7 s on the timeline, frames 75 up to 210.
  - It plays assets/city.mp4 from 12.4 s to 21.4 s in the file at 2 times its speed.
  - It has the effect `blur`, the component `builtin/blur`, with amount 4.
  - It is marked on the frame at 4.2 s, frame 126.
  - On screen then, from the bottom to the top: `interview`, `card`.
  - Mark 3, a box from 10%, 25% to 40%, 60%: Blur this
- The clip `card` on the track `overlay` in the sequence `main`.
  - From 3 s to 6 s on the timeline, frames 90 up to 180.
  - It is drawn by the component `builtin/title`, with text "Ada", size {{"$keys": [{{"t": 0, "v": 0}}, {{"t": 1, "v": 1}}]}}.
- The transition `cut` in the sequence `main`.
  - It is on the cut between the clips `interview` and `skyline`, at 7 s, frame 210, and takes 0.8 s.
  - It is drawn by the component `builtin/dissolve`, with its defaults.
- The visual track `overlay`, called "Overlay", in the sequence `main`.
  - Its clips: `card`.
- The marker `opening`, called "Opening", in the sequence `main`.
  - From 0 s to 7 s on the timeline, frames 0 up to 210.
- The file assets/city.mp4.
  - It is played by the clip `interview` in the sequence `main`, the clip `skyline` in the sequence `main`.
- A moment in the sequence `main`: 6.5 s, frame 195.
  - On screen then, from the bottom to the top: `interview`.
- A stretch in the sequence `main`.
  - From 1 s to 2 s on the timeline, frames 30 up to 60.
- The clip `gone`, which was called "Old title" and is no longer in the sequence `main`.

Marks were drawn on the frame, and are placed by how far they are from its left and its top.

The video changed since some of this was pointed at. What is above is how it is now."""
    )
