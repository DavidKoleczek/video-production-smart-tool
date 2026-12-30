"""A browser as its developer tools operate it: https://chromedevtools.github.io/devtools-protocol. It listens only on this
computer, and speaks JSON over a WebSocket, of which only what it uses is here."""

from base64 import b64encode
from collections import deque
from collections.abc import Callable
import contextlib
import json
import os
import queue
import socket
import struct
import threading
import time
from typing import Any
from urllib.parse import urlsplit

from video_production.schemas import VideoProductionError

# How long it gets to answer. What it is asked takes a fraction of a second.
ANSWER_SECONDS = 10
TEXT = 0x1
CLOSE = 0x8
LAST = 0x80


class DevTools:
    """A connection to the browser at `address`, for one thread. `failed` makes what it raises of what went wrong."""

    def __init__(self, address: str, failed: Callable[[str], VideoProductionError]) -> None:
        self._failed = failed
        url = urlsplit(address)
        try:
            self._socket = socket.create_connection((url.hostname or "", url.port or 0), timeout=ANSWER_SECONDS)
            self._stream = self._socket.makefile("rb")
            key = b64encode(os.urandom(16)).decode()
            self._socket.sendall(
                f"GET {url.path} HTTP/1.1\r\nHost: {url.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n".encode()
            )
            taken = b" 101 " in self._stream.readline()
            while self._stream.readline().strip():
                pass
        except OSError as error:
            raise failed(f"The browser could not be reached: {error}.") from None
        if not taken:
            raise failed("The browser refused the connection.")
        self._socket.settimeout(None)
        self.is_open = True
        self._asked = 0
        self._events: deque[dict[str, Any]] = deque()
        self._came: queue.SimpleQueue[dict[str, Any] | None] = queue.SimpleQueue()
        threading.Thread(target=self._read, daemon=True).start()

    def call(self, method: str, session: str | None = None, **parameters: Any) -> dict[str, Any]:
        """Have it do `method`, in the tab that `session` is attached to unless None, and return its answer."""
        self._asked += 1
        asked = {"id": self._asked, "method": method, "params": parameters}
        self._send(json.dumps(asked if session is None else asked | {"sessionId": session}).encode())
        until = time.monotonic() + ANSWER_SECONDS
        while (message := self._next(until)) is not None:
            if message.get("id") == self._asked:
                if "error" in message:
                    raise self._failed(
                        f"The browser refused {method}: {message['error'].get('message', '').rstrip('.')}."
                    )
                return message["result"]
            if "method" in message:
                self._events.append(message)
        raise self._failed(f"The browser did not answer to {method}.")

    def evaluate(self, session: str, script: str, **more: Any) -> Any:
        """What `script` comes to in the tab that `session` is attached to."""
        answer = self.call(
            "Runtime.evaluate", session, expression=script, returnByValue=True, awaitPromise=True, **more
        )
        if "exceptionDetails" in answer:
            thrown = answer["exceptionDetails"]
            raise self._failed(f"{thrown.get('exception', {}).get('description') or thrown['text']}.")
        return answer["result"].get("value")

    def attach(self, tab: str) -> str:
        """A session for `tab`."""
        return self.call("Target.attachToTarget", targetId=tab, flatten=True)["sessionId"]

    def event(self, until: float) -> dict[str, Any] | None:
        """The next thing it says by itself; None when nothing came `until` then, on the monotonic clock."""
        if self._events:
            return self._events.popleft()
        while (message := self._next(until)) is not None:
            if "method" in message:
                return message
        return None

    def close(self) -> None:
        with contextlib.suppress(OSError):
            self._socket.shutdown(socket.SHUT_RDWR)
        self._socket.close()

    def _next(self, until: float) -> dict[str, Any] | None:
        if not self.is_open:
            return None
        try:
            message = self._came.get(timeout=max(0.0, until - time.monotonic()))
        except queue.Empty:
            return None
        self.is_open = message is not None
        return message

    def _send(self, text: bytes) -> None:
        size = len(text)
        # What a client sends has to be masked, which a mask of zeros leaves as it is.
        if size < 126:
            head = struct.pack(">BB", LAST | TEXT, LAST | size)
        elif size < 1 << 16:
            head = struct.pack(">BBH", LAST | TEXT, LAST | 126, size)
        else:
            head = struct.pack(">BBQ", LAST | TEXT, LAST | 127, size)
        with contextlib.suppress(OSError):
            self._socket.sendall(head + bytes(4) + text)

    def _read(self) -> None:
        """Take in what it says until it is gone, by a thread of its own, so it never waits for this program."""
        with contextlib.suppress(OSError, ValueError, struct.error):
            while (message := self._message()) is not None:
                self._came.put(json.loads(message))
        self._came.put(None)

    def _message(self) -> bytes | None:
        pieces = []
        while True:
            kind, size = struct.unpack(">BB", self._stream.read(2))
            if size == 126:
                [size] = struct.unpack(">H", self._stream.read(2))
            elif size == 127:
                [size] = struct.unpack(">Q", self._stream.read(8))
            piece = self._stream.read(size)
            if kind & 0x0F == CLOSE:
                return None
            if kind & 0x0F <= TEXT:
                pieces.append(piece)
                if kind & LAST:
                    return b"".join(pieces)
