"""App: the two origins it is served from. One has the page and what it calls. The other has the stage, where the code
of components runs, and the files a video is made of, and can reach neither."""

import asyncio
import errno
from html import escape
import json
from pathlib import Path
import secrets
import socket
import threading
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, Response
from starlette.requests import ClientDisconnect
import uvicorn

from video_production.capabilities.app.attachments import new_upload
from video_production.capabilities.app.serving import CHECKED, NO_STORE, file_in, file_response
from video_production.capabilities.app.showing import Showing
from video_production.capabilities.app.view_tools import VIEW_TOOLS
from video_production.core.skill import DISTRIBUTION, version
from video_production.schemas import ChosenFiles, VideoProductionError
from video_production.shared.links import located
from video_production.shared.store import (
    ASSETS_FOLDER,
    CACHE_FOLDER,
    COMPONENTS_FOLDER,
    DATA_FOLDER,
    EXPORTS_FOLDER,
    REFERENCES_FOLDER,
    video_directory,
    videos_directory,
)

STATIC = Path(__file__).parent / "static"
# The one that draws a video for the app to show, and the one that exports it.
STAGE_PAGES = ("stage.html", "export.html")
BUILD_COMMAND = "uv run build-app.py"
HOST = "127.0.0.1"
# The stage's host. A browser takes it for another site than the app's, so it gives the stage a process of its own.
STAGE_HOST = "localhost"
STOP_TIMEOUT_SECONDS = 5
# How long a stop waits for what is being sent. A player's requests stay open for as long as its page does.
SENDING_TIMEOUT_SECONDS = 1
# How many ports are tried for one that is free on both of the computer's own addresses.
PORT_ATTEMPTS = 20
TOOLS = {tool.name: tool for tool in VIEW_TOOLS}
# The stage asks for no more of a file's sound than it holds in memory.
LONGEST_SOUND_SECONDS = 330
# A filmstrip's name changes with what is in it, and a piece of sound is asked for with when its file last changed.
UNCHANGING = "private, max-age=86400, immutable"
# A file the person attached is shown or played on the page, and runs nothing when it is opened by itself.
SHOWN_ONLY = {"Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'"}


class App:
    """The app being served: where to open it in a browser."""

    def __init__(self, url: str, servers: list[uvicorn.Server], threads: list[threading.Thread]) -> None:
        self.url = url
        self._servers = servers
        self._threads = threads

    def stop(self) -> None:
        """Disconnect every page and stop serving."""
        for server in self._servers:
            server.should_exit = True
        for thread in self._threads:
            thread.join(STOP_TIMEOUT_SECONDS)


class _RefusedError(Exception):
    """A request that did not come from the app's own page."""


def serve_app(showing: Showing, port: int | None = None) -> App:
    """Serve the app that shows `showing` from daemon threads, and return once both origins listen."""
    # Bound and listening before this returns, so the URL answers at once and a held port is a named failure.
    app_socket = _bind(port)
    try:
        stage_sockets = _bind_stage()
    except VideoProductionError:
        app_socket.close()
        raise
    app_origin = f"http://{HOST}:{app_socket.getsockname()[1]}"
    stage_origin = _origin_of(stage_sockets)
    # Whoever has the token reads the workspace's files, and only the app's page is given it.
    token = secrets.token_urlsafe(16)
    showing.stage_url = f"{stage_origin}/{token}"
    return _serve(
        app_origin,
        (_create_app_api(showing, app_origin, stage_origin), [app_socket]),
        (_create_stage_api(showing, token, app_origin, stage_origin), stage_sockets),
    )


def serve_stage(showing: Showing) -> App:
    """Serve what draws the videos of `showing` by itself, for a page that nobody else is given the URL of."""
    sockets = _bind_stage()
    origin, token = _origin_of(sockets), secrets.token_urlsafe(16)
    return _serve(f"{origin}/{token}", (_create_stage_api(showing, token, origin, origin), sockets))


def _origin_of(stage_sockets: list[socket.socket]) -> str:
    return f"http://{STAGE_HOST}:{stage_sockets[0].getsockname()[1]}"


def _serve(url: str, *served: tuple[FastAPI, list[socket.socket]]) -> App:
    servers: list[uvicorn.Server] = []
    threads: list[threading.Thread] = []
    for api, sockets in served:
        # Without a log config uvicorn leaves logging alone. Its default one writes a line for every request.
        config = uvicorn.Config(
            api,
            log_config=None,
            log_level="warning",
            lifespan="off",
            # The loop Windows has by default prints a traceback for each request a player drops as it seeks.
            loop="asyncio:SelectorEventLoop",
            timeout_graceful_shutdown=SENDING_TIMEOUT_SECONDS,
        )
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, kwargs={"sockets": sockets}, daemon=True)
        thread.start()
        servers.append(server)
        threads.append(thread)
    return App(url, servers, threads)


def _create_app_api(showing: Showing, origin: str, stage_origin: str) -> FastAPI:
    host = origin.removeprefix("http://")
    # The page shows what the stage has, and the frame the stage is in goes nowhere else: a component could take it to
    # another site, and what it read along with it.
    policy = (
        f"default-src 'self' {stage_origin} data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; "
        f"frame-src {stage_origin}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    )

    async def require_own_page(request: Request) -> None:
        # A page elsewhere can send requests here, and by a name of its own that leads to this computer it could read
        # the answers. Its browser says so in one header or the other.
        if request.headers.get("host") != host or request.headers.get("origin", origin) != origin:
            raise _RefusedError

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(require_own_page)])

    @api.exception_handler(_RefusedError)
    def refused(request: Request, error: _RefusedError) -> Response:
        return _failure(f"Only the app's own page, at {origin}, can use this.", "refused-origin", 403)

    @api.exception_handler(VideoProductionError)
    def failed(request: Request, error: VideoProductionError) -> Response:
        return _failure(str(error), error.reason)

    @api.exception_handler(Exception)
    def broke(request: Request, error: Exception) -> Response:
        return _failure(f"Something went wrong in {request.url.path}: {error!r}.", None, 500)

    @api.get("/api/health", include_in_schema=False)
    def health() -> Response:
        return JSONResponse({"name": DISTRIBUTION, "version": version()}, headers={"Cache-Control": NO_STORE})

    @api.put("/api/upload", include_in_schema=False)
    async def upload(
        request: Request, video: str, name: str, folder: str | None = None, workspace: str | None = None
    ) -> Response:
        directory = video_directory(video, showing.for_call(workspace))
        try:
            with showing.library.incoming_asset(name, folder, directory) as (partial, took), partial.open("wb") as file:
                async for piece in request.stream():
                    await asyncio.to_thread(file.write, piece)
        except ClientDisconnect:
            # The page went away, or the person cancelled. What came is gone, and nobody waits for an answer.
            return Response(status_code=400)
        asset = await asyncio.to_thread(showing.library.read_asset, took[0], directory)
        return Response(asset.model_dump_json(), media_type="application/json")

    @api.put("/api/attachment", include_in_schema=False)
    async def attach(request: Request, video: str, name: str, workspace: str | None = None) -> Response:
        """Takes in a file that was dropped or pasted into a message, and returns where it is."""
        path = new_upload(video_directory(video, showing.for_call(workspace)), name)
        try:
            with path.open("wb") as file:
                async for piece in request.stream():
                    await asyncio.to_thread(file.write, piece)
        except (ClientDisconnect, OSError) as error:
            path.unlink(missing_ok=True)
            return _failure(f"{name} could not be taken in: {error}. Check that the disk has room.", "not-written")
        return Response(ChosenFiles(paths=[path]).model_dump_json(), media_type="application/json")

    @api.get("/api/attachment", include_in_schema=False)
    def attachment(request: Request, path: str, workspace: str | None = None) -> Response:
        offered = showing.attachments(showing.for_call(workspace)).require_offered(Path(path), showing.chosen_files)
        return file_response(offered, request, CHECKED, SHOWN_ONLY)

    @api.get("/api/attachment-picture", include_in_schema=False)
    def attachment_picture(
        request: Request, video: str, path: str, height: int = 72, workspace: str | None = None
    ) -> Response:
        place = showing.for_call(workspace)
        offered = showing.attachments(place).require_offered(Path(path), showing.chosen_files)
        picture = showing.library.read_attachment_picture(
            video=video, path=str(offered), height=height, workspace=place
        )
        return file_response(picture, request, CHECKED, SHOWN_ONLY)

    @api.post("/api/{name}", include_in_schema=False)
    async def call(name: str, request: Request) -> Response:
        # Read before any answer. One given while the rest is still being sent can be lost as the connection closes.
        body = await request.body()
        tool = TOOLS.get(name)
        if tool is None:
            return _failure(f"There is no tool {name!r}. The tools are: {', '.join(TOOLS)}.", "no-such-tool", 404)
        try:
            sent = json.loads(body or b"{}")
        except ValueError as error:
            return _failure(f"`{name}` was sent something that is not JSON: {error}.", "bad-arguments")
        if not isinstance(sent, dict):
            return _failure(f"`{name}` takes a JSON object.", "bad-arguments")
        try:
            result = await asyncio.to_thread(tool.call, showing, sent)
        except OSError as error:
            return _failure(f"A file could not be read or written: {error}.", None)
        return Response(
            result.model_dump_json(by_alias=True),
            media_type="application/json",
            headers={"Cache-Control": NO_STORE},
        )

    @api.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def page(path: str, request: Request) -> Response:
        if not (STATIC / "index.html").is_file():
            return _not_compiled()
        found = file_in(STATIC, path or "index.html")
        # The stage's pages work only on its own origin.
        if found is None or found.name in STAGE_PAGES:
            return PlainTextResponse("Not found.", status_code=404)
        if found.suffix != ".html":
            return file_response(found, request, CHECKED)
        text = found.read_text(encoding="utf-8").replace("{{version}}", escape(version()))
        return HTMLResponse(text, headers={"Cache-Control": NO_STORE, "Content-Security-Policy": policy})

    return api


def _create_stage_api(showing: Showing, token: str, app_origin: str, stage_origin: str) -> FastAPI:
    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    router = APIRouter(prefix=f"/{token}")
    methods = ["GET", "HEAD"]
    # A scene is a page in a frame of the stage, which is in one of the app.
    stage_headers = _stage_headers(stage_origin, app_origin)
    scene_headers = _stage_headers(stage_origin, f"{app_origin} {stage_origin}")

    def sent(found: Path | None, request: Request, caching: str) -> Response:
        if found is None:
            return PlainTextResponse("Not found.", status_code=404, headers=scene_headers)
        return file_response(found, request, caching, scene_headers)

    @api.exception_handler(VideoProductionError)
    def failed(request: Request, error: VideoProductionError) -> Response:
        return PlainTextResponse(str(error), status_code=404, headers=scene_headers)

    @router.api_route("/{name}.html", methods=methods, include_in_schema=False)
    def stage(name: str, request: Request) -> Response:
        page = STATIC / f"{name}.html"
        if page.name not in STAGE_PAGES:
            return sent(None, request, NO_STORE)
        return file_response(page, request, NO_STORE, stage_headers) if page.is_file() else _not_compiled()

    @router.api_route("/assets/{path:path}", methods=methods, include_in_schema=False)
    def stage_asset(path: str, request: Request) -> Response:
        return sent(file_in(STATIC / "assets", path), request, CHECKED)

    @router.api_route("/components/builtin/{path:path}", methods=methods, include_in_schema=False)
    def builtin_component(path: str, request: Request) -> Response:
        return sent(file_in(showing.library.builtin_components, path), request, NO_STORE)

    @router.api_route("/components/shared/{path:path}", methods=methods, include_in_schema=False)
    def shared_component(path: str, request: Request) -> Response:
        root = videos_directory(showing.for_call(None)) / COMPONENTS_FOLDER
        return sent(file_in(root, path), request, NO_STORE)

    @router.api_route("/videos/{video}/files/{path:path}", methods=methods, include_in_schema=False)
    def video_file(video: str, path: str, request: Request) -> Response:
        directory = video_directory(video, showing.for_call(None))
        folder = path.split("/", 1)[0]
        if folder == REFERENCES_FOLDER:
            found = file_in(*located(path, directory))
        else:
            shown = (ASSETS_FOLDER, COMPONENTS_FOLDER, EXPORTS_FOLDER)
            found = file_in(directory, path) if folder in shown else None
        caching = NO_STORE if folder == COMPONENTS_FOLDER else UNCHANGING if request.query_params.get("v") else CHECKED
        return sent(found, request, caching)

    @router.api_route("/videos/{video}/thumbs/{path:path}", methods=methods, include_in_schema=False)
    def video_thumbnail(video: str, path: str, request: Request, at: float = 0, height: int = 72) -> Response:
        workspace = showing.for_call(None)
        picture = showing.library.read_thumbnail(video=video, path=path, at=at, height=height, workspace=workspace)
        return sent(picture, request, UNCHANGING if request.query_params.get("v") else CHECKED)

    @router.api_route("/videos/{video}/sound/{path:path}", methods=["GET"], include_in_schema=False)
    def video_sound(
        video: str,
        path: str,
        start: Annotated[float, Query(ge=0)],
        length: Annotated[float, Query(gt=0, le=LONGEST_SOUND_SECONDS)],
        speed: Annotated[float, Query(gt=0, le=100)] = 1,
    ) -> Response:
        workspace = showing.for_call(None)
        sound = showing.library.read_sound(
            video=video, path=path, start=start, length=length, workspace=workspace, speed=speed
        )
        return Response(sound, media_type="audio/wav", headers={"Cache-Control": UNCHANGING, **scene_headers})

    @router.api_route("/videos/{video}/cache/{path:path}", methods=methods, include_in_schema=False)
    def video_cache(video: str, path: str, request: Request) -> Response:
        cache = video_directory(video, showing.for_call(None)) / DATA_FOLDER / CACHE_FOLDER
        return sent(file_in(cache, path), request, UNCHANGING)

    api.include_router(router)
    return api


def _stage_headers(origin: str, framed_by: str) -> dict[str, str]:
    """What the stage's origin sends with everything: a policy that keeps a component's code from the network, and leave
    for a frame with no origin of its own to read the files, since whoever asks has the token."""
    policy = (
        f"default-src {origin} data: blob:; script-src {origin} data: blob: 'unsafe-inline'; "
        f"style-src {origin} data: blob: 'unsafe-inline'; object-src 'none'; base-uri {origin}; form-action 'none'; "
        f"frame-ancestors {framed_by}"
    )
    return {
        "Content-Security-Policy": policy,
        "Access-Control-Allow-Origin": "*",
        "Referrer-Policy": "no-referrer",
    }


def _failure(message: str, reason: str | None, status: int = 400) -> Response:
    return JSONResponse({"message": message, "reason": reason}, status_code=status)


def _not_compiled() -> Response:
    return PlainTextResponse(
        f"The app is not compiled. Run `{BUILD_COMMAND}` from the repository root.", status_code=503
    )


def _bind(port: int | None) -> socket.socket:
    # SO_REUSEADDR stays off: on Windows it lets a second app bind a port the first still holds.
    bound = socket.socket(socket.AF_INET)
    try:
        bound.bind((HOST, port or 0))
    except OSError as error:
        bound.close()
        raise VideoProductionError(
            f"The app could not bind {HOST}:{port}: {error.strerror or error}. "
            "Omit the port to have a free one chosen, or pass one nothing else holds.",
            "port-held",
        ) from error
    bound.listen()
    return bound


def _bind_stage() -> list[socket.socket]:
    """A port on both addresses `localhost` can lead to, so no other program answers for the stage on one of them."""
    for _ in range(PORT_ATTEMPTS):
        first = _bind(None)
        try:
            second = socket.socket(socket.AF_INET6)
        except OSError:
            return [first]
        try:
            second.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            second.bind(("::1", first.getsockname()[1]))
        except OSError as error:
            second.close()
            if error.errno not in (errno.EADDRINUSE, errno.EACCES):
                # The computer has no such address, so `localhost` does not lead there.
                return [first]
            first.close()
            continue
        second.listen()
        return [first, second]
    raise VideoProductionError("The app found no free port for the stage. Close other programs, then try again.")
