"""Operate the window of a program that only takes keys and the mouse, such as a game, to have something to record."""

from collections.abc import Callable
import math
import sys
from typing import TYPE_CHECKING

from video_production.capabilities.recording.recording import opened_window
from video_production.schemas import SentInput, VideoProductionError

if TYPE_CHECKING:
    from video_production.capabilities.recording.windows_input import Hands

# Longer than a frame, also at 30 a second, since a game looks once a frame which keys are down.
TAP_SECONDS = 0.07
IDLE_SECONDS = 20
BUTTON = "mouse-"
BUTTONS = ("left", "right", "middle")
# The virtual key codes of Windows. Any other key goes by the character on it.
KEYS = {
    "backspace": 0x08,
    "tab": 0x09,
    "enter": 0x0D,
    "shift": 0x10,
    "ctrl": 0x11,
    "alt": 0x12,
    "escape": 0x1B,
    "space": 0x20,
    "page-up": 0x21,
    "page-down": 0x22,
    "end": 0x23,
    "home": 0x24,
    "left": 0x25,
    "up": 0x26,
    "right": 0x27,
    "down": 0x28,
    "insert": 0x2D,
    "delete": 0x2E,
    **{f"f{number}": 0x6F + number for number in range(1, 13)},
}
STEPS = (
    "down:<key>, up:<key>, tap:<key>, hold:<key>:<seconds>, click, click:<button>, move:<x>:<y>, "
    "move:<x>:<y>:<seconds>, scroll:<clicks>, and wait:<seconds>"
)

type Act = Callable[["Hands"], None]


def send_input(window: str, steps: list[str], real: bool = False, idle_seconds: float = IDLE_SECONDS) -> SentInput:
    """Do `steps` in the window `window` names, one after the other."""
    if sys.platform != "win32":
        raise VideoProductionError("Sending input only works on Windows so far.", "cannot-run-here")
    # All are read first, so one that is wrong does not leave the others half done.
    acts = [(step, _acts(step)) for step in steps]
    if not acts:
        raise VideoProductionError(f"Name what to do: {STEPS}.", "bad-arguments")
    if not (math.isfinite(idle_seconds) and idle_seconds >= 0):
        raise VideoProductionError("How long to wait for (--idle-seconds) is 0 or more.", "bad-arguments")
    from video_production.capabilities.recording.windows_input import RealHands, WindowHands

    found = opened_window(window)
    hands = RealHands(found, idle_seconds) if real else WindowHands(found)
    hands.take()
    try:
        for step, each in acts:
            _do(step, each, hands)
    except BaseException:
        hands.give_up()
        raise
    finally:
        still_down = hands.leave()
    return SentInput(still_down=still_down)


def _do(step: str, acts: list[Act], hands: "Hands") -> None:
    try:
        for act in acts:
            act(hands)
    except VideoProductionError as error:
        raise VideoProductionError(f"{error} It ended at {step}, and let go of everything.", error.reason) from None


def _acts(step: str) -> list[Act]:
    """What to do for one step."""
    match step.strip().casefold().split(":"):
        case ["down", key]:
            pressed = _key(key, step)
            return [lambda hands: hands.press(pressed)]
        case ["up", key]:
            released = _key(key, step)
            return [lambda hands: hands.release(released)]
        case ["tap", key]:
            return _hold(_key(key, step), TAP_SECONDS)
        case ["hold", key, seconds]:
            return _hold(_key(key, step), _number(seconds, step))
        case ["click"]:
            return _hold(f"{BUTTON}left", TAP_SECONDS)
        case ["click", button]:
            return _hold(_key(BUTTON + button, step), TAP_SECONDS)
        case ["move", x, y, *seconds] if len(seconds) <= 1:
            across, down = _number(x, step, most=1), _number(y, step, most=1)
            during = _number(seconds[0], step) if seconds else 0
            return [lambda hands: hands.move(across, down, during)]
        case ["scroll", clicks]:
            turned = round(_number(clicks, step, least=-math.inf))
            return [lambda hands: hands.scroll(turned)]
        case ["wait", seconds]:
            waited = _number(seconds, step)
            return [lambda hands: hands.wait(waited)]
    raise VideoProductionError(f"{step!r} is not a step. There are {STEPS}.", "bad-arguments")


def _hold(key: str, seconds: float) -> list[Act]:
    return [
        lambda hands: hands.press(key),
        lambda hands: hands.wait(seconds),
        lambda hands: hands.release(key),
    ]


def _key(key: str, step: str) -> str:
    if key in KEYS or len(key) == 1 or key in {BUTTON + button for button in BUTTONS}:
        return key
    raise VideoProductionError(
        f"There is no key {key!r}, in {step!r}. A key is the character on it, such as w, or one of {', '.join(KEYS)}, "
        f"or a button of the mouse: {', '.join(BUTTON + button for button in BUTTONS)}.",
        "bad-arguments",
    )


def _number(text: str, step: str, least: float = 0, most: float = math.inf) -> float:
    try:
        number = float(text)
    except ValueError:
        number = math.nan
    if not (math.isfinite(number) and least <= number <= most):
        wanted = "a number of 0 or more" if math.isinf(most) else "a share of the window, from 0 to 1"
        raise VideoProductionError(
            f"{text!r} in {step!r} is not {'a number' if math.isinf(least) else wanted}.", "bad-arguments"
        )
    return number
