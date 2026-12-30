from collections.abc import Callable, Iterator
import dataclasses
import json
import os
from pathlib import Path
import socket
from types import SimpleNamespace
from typing import Any
from urllib.error import HTTPError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

from conftest import add_clip, change
import pytest

from video_production import lib
from video_production.capabilities.app import server
from video_production.capabilities.app.app_server import AppServer
from video_production.capabilities.app.serving import TYPES, PlayedResponse
from video_production.capabilities.app.view_tools import VIEW_TOOLS
from video_production.capabilities.components import components
from video_production.capabilities.produce_video import produce
from video_production.capabilities.produce_video.produce import ProduceVideoRequest
from video_production.capabilities.produce_video.tools import Tools
from video_production.schemas import Clip, RunRecord, SequenceContent, VideoDocument, VideoProductionError
from video_production.shared.runs import store

TIMEOUT_SECONDS = 5


@pytest.fixture
def open_app(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[Callable[..., AppServer]]:
    # Pages of the test's own stand for the compiled ones, so what the server does with them is tested without Node.
    static = tmp_path / "static"
    (static / "assets").mkdir(parents=True)
    (static / "index.html").write_text("the app {{version}}", encoding="utf-8")
    (static / "stage.html").write_text("the stage", encoding="utf-8")
    (static / "export.html").write_text("what exports", encoding="utf-8")
    (static / "assets" / "index.js").write_text("export {}", encoding="utf-8")
    monkeypatch.setattr(server, "STATIC", static)
    library = tmp_path / "library"
    (library / "title").mkdir(parents=True)
    (library / "title" / "index.js").write_text("export default {}", encoding="utf-8")
    (library / "title" / "scene.html").write_text("a scene", encoding="utf-8")
    monkeypatch.setattr(components, "LIBRARY", library)
    opened: list[AppServer] = []

    def open_with(workspace: Path | None = None) -> AppServer:
        app = lib.app_server(workspace)
        app.open()
        opened.append(app)
        return app

    yield open_with
    for app in opened:
        app.close()


def send(
    url: str, method: str = "GET", body: bytes | None = None, headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    request = Request(url, data=body, method=method, headers=headers or {})
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
    except HTTPError as error:
        return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()


def call(app: AppServer, tool: str, **arguments: Any) -> dict[str, Any]:
    """What the tool answers, as the app's own page calls it. A failure is what it says, with its `status`."""
    url = app.open().url
    status, _, body = send(f"{url}/api/{tool}", "POST", json.dumps(arguments).encode(), {"Origin": url})
    return json.loads(body) if status == 200 else {**json.loads(body), "status": status}


def test_only_the_app_s_own_page_is_answered(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    url = open_app(tmp_path).open().url
    stage = url.replace("127.0.0.1", "localhost")

    status, _, body = send(f"{url}/api/health")
    assert (status, json.loads(body)["name"]) == (200, "video-production")
    for headers in ({"Origin": "https://example.com"}, {"Origin": "null"}, {"Origin": stage}, {"Host": "example.com"}):
        status, _, body = send(f"{url}/api/list_videos", "POST", b"{}", headers)
        assert (status, json.loads(body)["reason"]) == (403, "refused-origin")
        assert send(f"{url}/api/upload?video=a&name=b", "PUT", b"", headers)[0] == 403
    # By another name for this computer, as a page elsewhere could give it.
    assert send(f"{url}/", headers={"Host": urlsplit(stage).netloc})[0] == 403


def test_each_origin_has_its_own_page_and_nothing_else(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    url, stage = app.open().url, app.showing.stage_url

    status, headers, body = send(f"{url}/")
    assert (status, body, headers["cache-control"]) == (200, f"the app {lib.version()}".encode(), "no-store")
    # A component that takes its frame to another site is stopped by the page around it.
    assert f"frame-src {stage.rsplit('/', 1)[0]};" in headers["content-security-policy"]
    status, headers, _ = send(f"{url}/assets/index.js")
    assert (status, headers["content-type"].split(";")[0]) == (200, "text/javascript")
    assert [send(f"{url}/{page}")[0] for page in ("stage.html", "export.html")] == [404, 404]
    assert send(f"{url}/../server.py")[0] == 404

    status, headers, body = send(f"{stage}/stage.html")
    policy = headers["content-security-policy"]
    origin = stage.rsplit("/", 1)[0]
    assert (status, body, headers["cache-control"]) == (200, b"the stage", "no-store")
    assert origin.startswith("http://localhost:")
    assert policy.startswith(f"default-src {origin} data: blob:; ")
    assert policy.endswith(f"frame-ancestors {url}")
    assert "*" not in policy
    assert send(f"{stage}/assets/index.js")[0] == 200
    assert send(f"{stage}/index.html")[0] == 404
    with app.stage() as alone:
        assert alone != stage
        assert send(f"{alone}/export.html")[2] == b"what exports"
    for path in ("/stage.html", "/wrong/stage.html", "/assets/index.js"):
        assert send(f"{origin}{path}")[0] == 404


def test_a_page_that_is_not_compiled_says_how_to(
    tmp_path: Path, open_app: Callable[..., AppServer], monkeypatch: pytest.MonkeyPatch
) -> None:
    app = open_app(tmp_path)
    monkeypatch.setattr(server, "STATIC", tmp_path / "nowhere")

    for url in (f"{app.open().url}/", f"{app.showing.stage_url}/stage.html"):
        status, _, body = send(url)
        assert (status, b"uv run build-app.py" in body) == (503, True)


def test_the_stage_reads_the_files_of_a_video_and_parts_of_them(
    tmp_path: Path, open_app: Callable[..., AppServer]
) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    (folder / "assets" / "a city.mp4").write_bytes(bytes(range(100)))
    (folder / "components" / "card").mkdir(parents=True)
    (folder / "components" / "card" / "index.js").write_text("export default {}", encoding="utf-8")
    shared = tmp_path / ".video-production" / "components" / "logo"
    shared.mkdir(parents=True)
    (shared / "index.js").write_text("export default {}", encoding="utf-8")
    app = open_app(tmp_path)

    opened = call(app, "open_video", video=video, workspace=str(tmp_path))
    files, stage = opened["files"], app.showing.stage_url

    assert opened["stage"] == f"{stage}/stage.html"
    assert (files, opened["media"]) == (f"{stage}/videos/{video}/files", f"{stage}/videos/{video}")
    status, headers, body = send(f"{files}/assets/{quote('a city.mp4')}", headers={"Range": "bytes=10-19"})
    assert (status, body, headers["content-range"]) == (206, bytes(range(10, 20)), "bytes 10-19/100")
    assert (headers["content-type"], headers["cache-control"]) == ("video/mp4", "no-cache")
    kept = {"If-None-Match": headers["etag"]}
    assert send(f"{files}/assets/{quote('a city.mp4')}", headers=kept)[0] == 304
    status, headers, body = send(f"{files}/assets/{quote('a city.mp4')}", "HEAD")
    assert (status, body, headers["content-length"]) == (200, b"", "100")
    for url in (f"{files}/components/card/index.js", f"{stage}/components/shared/logo/index.js"):
        status, headers, _ = send(url)
        assert (status, headers["cache-control"]) == (200, "no-store")
        assert headers["content-type"].split(";")[0] == "text/javascript"
    status, headers, _ = send(f"{stage}/components/builtin/title/scene.html")
    # The scene is in a frame of the stage, which is in one of the app.
    ancestors = f"frame-ancestors {app.open().url} http://{urlsplit(stage).netloc}"
    assert (status, headers["content-security-policy"].endswith(ancestors)) == (200, True)
    for path in ("video.json", ".agents/chats.json", "assets/../video.json", "assets/%2e%2e/video.json", "assets", ""):
        assert send(f"{files}/{path}")[0] == 404
    assert send(f"{files}/assets/{quote('..\\video.json', safe='')}")[0] == 404
    assert send(f"{opened['media']}/thumbs/assets/nope.mp4")[0] == 404
    assert send(f"{opened['media']}/sound/assets/nope.mp4?start=0&length=10")[0] == 404
    assert send(f"{opened['media']}/sound/assets/nope.mp4?start=0&length=3600")[0] == 422


def test_a_file_on_its_way_to_a_player_can_still_be_moved(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    path = tmp_path / ".video-production" / video / "assets" / "long.txt"
    # More than what the connection holds on its way, so the server is still sending while nothing is read.
    path.write_bytes(bytes(50_000_000))
    app = open_app(tmp_path)
    url = urlsplit(f"{app.showing.media_url(video)}/files/assets/long.txt")
    with socket.create_connection((url.hostname, url.port), TIMEOUT_SECONDS) as player:
        player.sendall(f"GET {url.path} HTTP/1.1\r\nHost: {url.netloc}\r\n\r\n".encode())
        assert player.recv(100).startswith(b"HTTP/1.1 200")

        moved = lib.move_asset(video, "assets/long.txt", "assets/moved.txt", workspace=tmp_path)

    assert moved == "assets/moved.txt"
    assert not path.exists()


def test_an_export_plays_in_the_app_and_other_files_of_the_video_do_not(
    tmp_path: Path, open_app: Callable[..., AppServer]
) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    exports = tmp_path / ".video-production" / video / "exports"
    exports.mkdir(exist_ok=True)
    (exports / "City tour.mp4").write_bytes(b"a film")
    files = f"{open_app(tmp_path).showing.media_url(video)}/files"

    status, headers, body = send(f"{files}/exports/City%20tour.mp4?v=")

    assert (status, headers["content-type"], body) == (200, "video/mp4", b"a film")
    # The next export has the same name, so the browser has to ask whether it is another.
    assert headers["cache-control"] == "no-cache"
    assert send(f"{files}/video.json")[0] == 404


def test_open_ended_ranges_are_capped_into_chunks_and_versioned_assets_cache(
    tmp_path: Path, open_app: Callable[..., AppServer], monkeypatch: pytest.MonkeyPatch
) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    data = bytes(i % 251 for i in range(1000))
    (tmp_path / ".video-production" / video / "assets" / "clip.mp4").write_bytes(data)
    monkeypatch.setattr(PlayedResponse, "open_range_bytes", 300)
    app = open_app(tmp_path)
    base_url = f"{app.showing.media_url(video)}/files/assets/clip.mp4"

    status, headers, body = send(base_url, headers={"Range": "bytes=0-"})
    assert (status, body, headers["content-range"], headers["content-length"]) == (
        206,
        data[:300],
        "bytes 0-299/1000",
        "300",
    )

    status, headers, body = send(base_url, headers={"Range": "bytes=300-"})
    assert (status, body, headers["content-range"]) == (206, data[300:600], "bytes 300-599/1000")

    status, headers, body = send(base_url, headers={"Range": "bytes=900-"})
    assert (status, body, headers["content-range"]) == (206, data[900:], "bytes 900-999/1000")

    # Explicit bounded range and full GET remain untouched.
    status, headers, body = send(base_url, headers={"Range": "bytes=0-699"})
    assert (status, len(body), headers["content-range"]) == (206, 700, "bytes 0-699/1000")
    status, headers, body = send(f"{base_url}?v=2026-01-01T00:00:00Z")
    assert (status, len(body)) == (200, 1000)
    assert "immutable" in headers["cache-control"]


def test_a_call_works_in_the_workspace_shown_or_is_refused(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    first, second = tmp_path / "first", tmp_path / "second"
    for folder in (first, second):
        folder.mkdir()
    app = open_app()

    assert call(app, "list_videos")["reason"] == "no-workspace"
    assert call(app, "open_app_workspace", path=str(first))["current"] == str(first)
    assert call(app, "create_video", title="City tour", workspace=str(first))["id"] == "city-tour"
    call(app, "open_app_workspace", path=str(second / ".video-production"))
    refused = call(app, "create_video", title="City tour", workspace=str(first))

    assert (refused["reason"], refused["status"]) == ("workspace-changed", 400)
    assert call(app, "list_videos", workspace=str(second))["videos"] == []
    recent = call(app, "read_app_workspaces")["recent"]
    assert [each["path"] for each in recent] == [str(second), str(first)]
    assert open_app().workspace == second
    assert [each["path"] for each in call(app, "forget_app_workspace", path=str(second))["recent"]] == [str(first)]
    second.rename(tmp_path / "gone")
    assert call(app, "list_videos")["reason"] == "no-such-workspace"


def test_a_video_is_edited_through_the_tools(
    tmp_path: Path, open_app: Callable[..., AppServer], probed: list[str]
) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    url = app.open().url
    uploads = [
        send(f"{url}/api/upload?video={video}&folder=&name={quote('../city.mp4', safe='')}", "PUT", b"footage"),
        send(f"{url}/api/upload?video={video}&folder=assets/new&name=city.mp4", "PUT", b"", {"Origin": url}),
    ]
    base = call(app, "open_video", video=video)["video"]["document"]
    edited = json.loads(json.dumps(base))
    clip = {"track": "video-1", "start": 0, "duration": 2, "content": {"type": "media", "asset": "assets/city.mp4"}}
    edited["sequences"]["main"]["clips"]["city"] = clip
    change(video, tmp_path, lambda document: setattr(document, "title", "Skyline"))

    saved = call(app, "save_video", video=video, document=edited, base=base)

    assert [json.loads(body)["path"] for _, _, body in uploads] == ["assets/city.mp4", "assets/new/city.mp4"]
    assert (saved["document"]["title"], saved["conflicts"], saved["problems"]) == ("Skyline", [], [])
    assert call(app, "read_changes", video=video)["document"] == saved["revision"]
    listed = call(app, "list_videos")["videos"][0]
    assert listed["poster"] == f"{app.showing.media_url(video)}/thumbs/assets/city.mp4?at=0&height=270"
    moved = call(app, "move_asset", video=video, path="assets/city.mp4", to="assets/new/city.mp4")
    copied = call(app, "copy_asset", video=video, path="assets/new/city (2).mp4", to="assets/new/city (2).mp4")
    assert (moved["path"], copied["path"]) == ("assets/new/city (2).mp4", "assets/new/city (2) (2).mp4")
    assert call(app, "delete_asset", video=video, path=copied["path"]) == {}
    listed = call(app, "list_assets", video=video)["assets"]
    assert [asset["path"] for asset in listed] == ["assets/new/city (2).mp4", "assets/new/city.mp4"]
    history = call(app, "save_version", video=video, label="Mine")
    assert history["versions"][-1]["author"] == {"kind": "person", "name": None}
    edited_again = call(app, "open_video", video=video)["video"]["document"]
    edited_again["sequences"]["main"]["clips"] = {}
    call(app, "save_video", video=video, document=edited_again, base=None)
    unsaved = call(app, "list_versions", video=video)
    assert (unsaved["unsaved"], unsaved["unsaved_parts"]) == (True, ["timeline"])
    discarded = call(app, "discard_changes", video=video)
    assert discarded["unsaved"] is False
    assert len(discarded["versions"]) == len(history["versions"])
    assert "city" in call(app, "open_video", video=video)["video"]["document"]["sequences"]["main"]["clips"]
    call(app, "save_view", video=video, view={"playhead": 1.5})
    assert call(app, "open_video", video=video)["view"]["playhead"] == 1.5
    chat = call(app, "send_message", video=video, text="Hello")["chats"][0]
    prompt = call(app, "read_prompt", video=video, chat=chat["id"], message=chat["messages"][0]["id"])
    assert prompt["text"].startswith("Hello\n")
    assert call(app, "delete_video", video=video) == {}
    assert call(app, "open_video", video=video)["reason"] == "no-such-video"


def test_what_is_not_sent_is_there_when_the_video_opens_again(
    tmp_path: Path, open_app: Callable[..., AppServer]
) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    chat = call(app, "send_message", video=video, text="Hello")["chats"][0]["id"]
    mark = {"shape": "arrow", "points": [[0.1, 0.1], [0.5, 0.25]], "note": "Slower"}
    frame = {"kind": "moment", "sequence": "main", "start": 1.5, "label": "0:01:15", "marks": [mark]}
    folder = tmp_path / ".video-production" / video / ".agents"

    def drafts() -> dict[str, Any]:
        return call(app, "open_video", video=video)["drafts"]

    unwritten = drafts()
    call(app, "save_draft", video=video, draft={"text": "And the end", "references": [frame]})
    call(app, "save_draft", video=video, chat=chat, draft={"text": "Goodbye"})
    call(app, "save_marked", video=video, frames=[frame])
    call(app, "save_draft", video=video, draft={"text": "And the end", "references": [frame]})
    kept = drafts()
    call(app, "save_draft", video=video, chat=chat, draft={})
    emptied = drafts()
    (folder / "draft.json").write_text("{", encoding="utf-8")

    assert unwritten == {"text": "", "references": [], "files": [], "chats": {}, "marked": []}
    assert kept["marked"] == kept["references"]
    assert (kept["text"], kept["references"][0]["marks"]) == ("And the end", [mark])
    assert kept["chats"][chat]["text"] == "Goodbye"
    assert (emptied["text"], emptied["chats"]) == ("And the end", {})
    assert drafts() == unwritten


def test_a_message_goes_to_the_agent_at_work_or_starts_one(
    tmp_path: Path, open_app: Callable[..., AppServer], monkeypatch: pytest.MonkeyPatch
) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    folder = tmp_path / ".video-production" / video / ".agents"
    asked: list[ProduceVideoRequest] = []

    async def detached(request: ProduceVideoRequest, tools: Tools) -> SimpleNamespace:
        """Keeps the run as the process that would do its work does."""
        asked.append(request)
        run = RunRecord(
            id=f"run-{len(asked)}", prompt=request.prompt, model="gpt-6.3-astra", reasoning_effort="low", pid=0
        )
        sent = tools.send_message(request.prompt, request.author, chat=request.chat, run=run.id)
        run.chat, run.pid = sent.chat.id, os.getpid()
        store.run_folder(folder, run.id).mkdir(parents=True)
        with store.beginning(folder) as runs:
            runs.append(run)
        return SimpleNamespace(run_id=run.id, chat=run.chat)

    monkeypatch.setattr(produce, "detached", detached)
    before = call(app, "read_changes", video=video)["runs"]
    first = call(app, "ask_agent", video=video, text="Longer", model="gpt-6.3-astra", reasoning_effort="low")
    working = call(app, "list_videos")["videos"][0]["is_worked_on"]
    told = call(app, "ask_agent", video=video, chat=first["chat"], text="Slower")
    call(app, "stop_agent", video=video, chat=first["chat"])
    undeletable = call(app, "delete_chat", video=video, chat=first["chat"])
    [run] = store.load_runs(folder)
    store.save_run(folder, run.model_copy(update={"status": "cancelled"}))
    second = call(app, "ask_agent", video=video, chat=first["chat"], text="Go on")
    did = call(app, "read_activity", video=video)

    assert before != call(app, "read_changes", video=video)["runs"]
    assert [(each.prompt, each.chat, each.new_chat) for each in asked] == [
        ("Longer", None, True),
        ("Go on", first["chat"], False),
    ]
    assert (asked[0].model, asked[0].author.kind) == ("gpt-6.3-astra", "person")
    assert (working, told["run"], second["run"]) == (True, "run-1", "run-2")
    assert [each["text"] for each in second["chats"]["chats"][0]["messages"]] == ["Longer", "Slower", "Go on"]
    assert (store.run_folder(folder, "run-1") / store.CANCEL).exists()
    assert undeletable["reason"] == "already-running"
    assert [each["id"] for each in did["runs"]] == ["run-1", "run-2"]
    renamed = call(app, "rename_chat", video=video, chat=first["chat"], name="Pace")
    assert (renamed["title"], renamed["is_named"]) == ("Pace", True)
    assert {each["id"] for each in call(app, "list_intelligence_models")["models"]} >= {"gpt-6.3-astra"}
    offered = call(app, "list_media_models", checked=False)["kinds"]
    assert [each["kind"] for each in offered] == ["image", "sound-effect"]


def test_only_files_the_app_offers_can_be_attached(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    url = app.open().url
    styles = tmp_path / "styles"
    (styles / "old").mkdir(parents=True)
    for name in ("10.txt", "2.txt", ".hidden", "old/1.txt"):
        (styles / name).write_text(name, encoding="utf-8")
    secret = tmp_path / "secret.txt"
    secret.write_text("secret", encoding="utf-8")
    app.showing.windows = dataclasses.replace(
        app.showing.windows,
        choose_files=lambda *asked: [secret],
        choose_folder=lambda *asked: styles,
    )

    def read(path: str | Path) -> tuple[int, bytes]:
        status, headers, body = send(f"{url}/api/attachment?{urlencode({'path': str(path)})}")
        assert status != 200 or headers["content-security-policy"].startswith("sandbox")
        return status, body

    def dropped(name: str, content: bytes) -> str:
        query = urlencode({"video": video, "name": name})
        return json.loads(send(f"{url}/api/attachment?{query}", "PUT", content, {"Origin": url})[2])["paths"][0]

    refused = [read(secret)[0], read(styles / "2.txt")[0], read(f"{styles}/old/../../secret.txt")[0]]
    unsent = call(app, "ask_agent", video=video, text="Like this", files=[str(secret)])
    uploads = [dropped("style.txt", b"one"), dropped("style.txt", b"another")]
    folder = call(app, "add_attachment_folder")["path"]
    listed = call(app, "list_attachable_folder", folder=folder)
    call(app, "pin_attachment", path=str(styles / "2.txt"), is_pinned=True)
    offered = call(app, "list_attachable", video=video)
    call(app, "pin_attachment", path=folder, is_pinned=False)
    call(app, "save_draft", video=video, draft={"files": [uploads[0], str(styles / "10.txt"), str(styles / "2.txt")]})

    assert refused == [400, 400, 400]
    assert unsent["reason"] == "not-offered"
    assert [read(path) for path in uploads] == [(200, b"one"), (200, b"another")]
    assert [Path(path).name for path in uploads] == ["style.txt", "style.txt"]
    assert ([each["name"] for each in listed["files"]], listed["is_cut"]) == (["2.txt", "10.txt", "1.txt"], False)
    assert listed["files"][2]["folder"] == "old"
    assert ([each["name"] for each in offered["pinned"]], offered["folders"]) == (["2.txt"], [folder])
    assert call(app, "list_attachable_folder", folder=folder)["reason"] == "not-offered"
    # What is not offered any more is not in the message either.
    assert call(app, "open_video", video=video)["drafts"]["files"] == [uploads[0], str(styles / "2.txt")]
    # What they chose in the dialog can be read from then on.
    assert call(app, "choose_attachments")["paths"] == [str(secret)]
    assert read(secret) == (200, b"secret")


def test_the_page_learns_which_video_was_open_last(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    videos = [call(app, "create_video", title=title)["id"] for title in ("First", "Second", "Third")]
    unopened = call(app, "list_videos")["last"]

    # The first is the one left last, whichever was changed or made since.
    for minutes, video in enumerate(("second", "first")):
        call(app, "save_view", video=video, view={"playhead": 1})
        kept = tmp_path / ".video-production" / video / ".agents" / "view.json"
        os.utime(kept, (minutes * 60, minutes * 60))
    opened = call(app, "list_videos")["last"]
    call(app, "delete_video", video="first")

    assert (videos, unopened, opened) == (["first", "second", "third"], None, "first")
    assert call(app, "list_videos")["last"] == "second"


def test_a_picture_of_a_video_is_found_in_the_sequences_it_plays(
    tmp_path: Path, open_app: Callable[..., AppServer], probed: list[str]
) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    (tmp_path / ".video-production" / video / "assets" / "city.mp4").write_bytes(b"footage")

    def nest(document: VideoDocument) -> None:
        add_clip(document, "city", 2, 1)
        document.sequences["day"] = document.sequences["main"].model_copy(deep=True)
        document.sequences["main"].clips = {
            # A sequence that plays itself has none, and is not looked through without end.
            "itself": Clip(
                track="overlay", start=0, duration=1, content=SequenceContent(type="sequence", sequence="main")
            ),
            "day": Clip(track="video-1", start=1, duration=3, content=SequenceContent(type="sequence", sequence="day")),
        }

    change(video, tmp_path, nest)

    poster = call(app, "list_videos")["videos"][0]["poster"]
    assert poster == f"{app.showing.media_url(video)}/thumbs/assets/city.mp4?at=0&height=270"


def test_animated_values_keep_their_name_on_the_way_to_the_page(
    tmp_path: Path, open_app: Callable[..., AppServer]
) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    document = call(app, "open_video", video=video)["video"]["document"]
    keys = {"$keys": [{"t": 0, "v": 0, "ease": [0.1, 0, 0.2, 1]}, {"t": 1, "v": 1, "ease": "hold"}]}
    document["sequences"]["main"]["clips"]["a"] = {
        "track": "overlay",
        "start": 0,
        "duration": 1,
        "content": {"type": "generated", "component": "local/card", "params": {"size": keys}},
        "layout": {"opacity": keys},
    }

    saved = call(app, "save_video", video=video, document=document, base=None)

    clip = saved["document"]["sequences"]["main"]["clips"]["a"]
    assert (clip["layout"]["opacity"], clip["content"]["params"]["size"]) == (keys, keys)
    call(app, "save_version", video=video, label="")
    kept = call(app, "read_version", video=video, version="v2")["document"]
    assert kept["sequences"]["main"]["clips"]["a"] == clip


def test_an_upload_that_stops_partway_leaves_nothing(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    url = urlsplit(app.open().url)
    assets = tmp_path / ".video-production" / video / "assets"

    with socket.create_connection((url.hostname, url.port), TIMEOUT_SECONDS) as page:
        page.sendall(
            f"PUT /api/upload?video={video}&name=a.txt HTTP/1.1\r\nHost: {url.netloc}\r\nContent-Length: 100\r\n\r\nhalf".encode()
        )
    # Answered by the same server after the one that stopped.
    send(f"{app.open().url}/api/upload?video={video}&name=b.txt", "PUT", b"whole")
    app.close()

    assert [path.name for path in assets.iterdir()] == ["b.txt"]


def test_what_a_tool_does_not_take_is_refused_by_name(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    url = app.open().url

    assert call(app, "nope")["reason"] == "no-such-tool"
    assert "video" in call(app, "open_video")["message"]
    for body in (b"{", b"[]", b"\xff"):
        assert json.loads(send(f"{url}/api/list_videos", "POST", body)[2])["reason"] == "bad-arguments"


def test_the_person_chooses_files_and_folders_in_a_window(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    video = call(app, "create_video", title="City tour")["id"]
    source = tmp_path / "downloads" / "notes.txt"
    source.parent.mkdir()
    source.write_text("hello", encoding="utf-8")
    asked: list[Path] = []
    shown: list[Path] = []

    def choose_files(opened: Path, title: str, instead: str) -> list[Path]:
        asked.append(opened)
        # A second click while the window is open.
        assert call(app, "choose_app_workspace")["reason"] == "dialog-open"
        return [source]

    app.showing.windows = dataclasses.replace(
        app.showing.windows,
        choose_files=choose_files,
        choose_folder=lambda opened, title, instead, must_exist: source.parent if must_exist else tmp_path / "made",
        show_in_file_manager=shown.append,
    )

    chosen = [*call(app, "choose_assets")["paths"], *call(app, "choose_assets", folders=True)["paths"]]
    call(app, "choose_assets")
    came = call(app, "import_assets", video=video, paths=[*chosen, str(tmp_path / "gone.mp4")], folder="assets/day")

    assert chosen == [str(source), str(source.parent)]
    assert came["assets"] == ["assets/day/notes.txt", "assets/day/downloads/notes.txt"]
    assert [refusal["reason"] for refusal in came["refused"]] == ["no-such-file"]
    assert asked == [tmp_path, tmp_path]
    call(app, "show_asset", video=video, path="assets/day/notes.txt")
    call(app, "show_component", video=video, ref="builtin/title")
    assert shown == [
        tmp_path / ".video-production" / video / "assets" / "day" / "notes.txt",
        tmp_path / "library" / "title",
    ]
    assert call(app, "show_component", video=video, ref="local/gone")["reason"] == "no-such-component"
    assert call(app, "choose_app_workspace", is_new=True) == {"path": str(tmp_path / "made")}
    assert (tmp_path / "made").is_dir()


def test_settings_are_the_person_s_in_every_workspace(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    app = open_app(tmp_path)
    settings = call(app, "read_app_settings")

    call(app, "save_app_settings", settings={**settings, "theme": "light"})

    assert settings["theme"] == "dark"
    assert call(open_app(), "read_app_settings")["theme"] == "light"


def test_a_port_in_use_is_named_and_a_video_opens_by_its_address(
    tmp_path: Path, open_app: Callable[..., AppServer]
) -> None:
    lib.create_video(title="City tour", workspace=tmp_path)
    app = open_app(tmp_path)
    port = urlsplit(app.open().url).port

    assert app.video_url("City-Tour") == f"http://127.0.0.1:{port}/#/city-tour"
    with pytest.raises(VideoProductionError) as held:
        lib.app_server(tmp_path).open(port)
    assert held.value.reason == "port-held"
    app.close()
    # Stopped, it lets go of the port, so the next one can answer the same bookmark.
    again = lib.app_server(tmp_path)
    assert urlsplit(again.open(port).url).port == port
    again.close()


def test_file_types_do_not_come_from_the_computer() -> None:
    names = {"a.js": "text/javascript", "a.mjs": "text/javascript", "a.mp4": "video/mp4", "a.wav": "audio/wav"}

    # Python calls this one by its older name.
    assert {name: (TYPES.guess_type(name)[0] or "").replace("x-wav", "wav") for name in names} == names


def test_every_tool_says_what_it_does_under_a_name_of_its_own() -> None:
    assert len({tool.name for tool in VIEW_TOOLS}) == len(VIEW_TOOLS)
    assert all(tool.description.endswith(".") for tool in VIEW_TOOLS)


def test_references_are_shown_and_linked_from_the_app(tmp_path: Path, open_app: Callable[..., AppServer]) -> None:
    video = lib.create_video(title="City tour", workspace=tmp_path).id
    folder = tmp_path / ".video-production" / video
    films = tmp_path / "films"
    for path in (folder / ".references" / "mood.txt", films / "night" / "rain.txt", films / ".secret.txt"):
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text(path.stem, encoding="utf-8")
    (tmp_path / "private.txt").write_text("private", encoding="utf-8")
    app = open_app(tmp_path)
    shown: list[Path] = []
    app.showing.windows = dataclasses.replace(
        app.showing.windows,
        choose_folder=lambda opened, title, instead, must_exist: films,
        show_in_file_manager=shown.append,
    )
    files = call(app, "open_video", video=video)["files"]

    chosen = call(app, "choose_linked_folder")["path"]
    linked = call(app, "link_folder", video=video, folder=chosen)
    listed = call(app, "list_references", video=video)
    status, _, body = send(
        f"{app.open().url}/api/upload?video={video}&folder=.references&name=mood.txt", "PUT", b"new", {}
    )

    assert linked == {"path": ".references/films"}
    assert [each["path"] for each in listed["assets"]] == [".references/films/night/rain.txt", ".references/mood.txt"]
    assert listed["linked"] == [
        {"path": ".references/films", "folder": str(films), "is_missing": False, "is_cut": False}
    ]
    assert (status, json.loads(body)["path"]) == (200, ".references/mood (2).txt")
    for path, text in ((".references/mood.txt", b"mood"), (".references/films/night/rain.txt", b"rain")):
        assert send(f"{files}/{path}")[::2] == (200, text)
    hidden = ".references/.folders.json", ".references/films/.secret.txt"
    outside = ".references/films/%2e%2e/private.txt", ".references/films/..%2fprivate.txt", ".references"
    for path in (*hidden, *outside):
        assert send(f"{files}/{path}")[0] == 404
    assert call(app, "link_folder", video=video, folder=str(tmp_path / "gone"))["reason"] == "no-such-folder"
    for path in (".references", ".references/films/night/rain.txt"):
        call(app, "show_asset", video=video, path=path)
    assert shown == [folder / ".references", films / "night" / "rain.txt"]
    assert call(app, "show_asset", video=video, path=".references/nope.txt")["reason"] == "no-such-asset"
