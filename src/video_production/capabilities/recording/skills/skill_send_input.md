`send-input` presses keys and uses the mouse in one window, for a game or anything else that has to be played to be
recorded. It holds them for as long as you say, several at once, which `cua-driver` cannot. Use that for typing, menus,
and to see what the window shows. It works on Windows only so far.

```bash
video-production send-input --window "Space Race" down:w wait:1 hold:a:0.5 click
video-production send-input --window "Space Race" move:0.5:0.4:0.3 hold:mouse-left:2 up:w
```

```python
from video_production.lib import send_input

send_input(window="Space Race", steps=["down:w", "wait:1", "hold:a:0.5", "click"])
```

## Arguments

- `STEPS`: What to do, one after the other:
  - `down:<key>` and `up:<key>`: Press a key, and let go of it. What is done in between is done with it held.
  - `tap:<key>` and `hold:<key>:<seconds>`: Both, right after each other or that long apart.
  - `click` and `click:right`: Tap a button of the mouse, where it is.
  - `move:<x>:<y>` and `move:<x>:<y>:<seconds>`: Move the mouse to that share of the window's width and height, each from
    0 to 1, at once or over that long. The title bar is not part of it, though it is in a picture of the window.
  - `scroll:<clicks>`: Turn the wheel, up, or down with a number below 0.
  - `wait:<seconds>`: Go on with the next one only then.
- A key is the character on it, such as `w`, or `space`, `enter`, `escape`, `tab`, `shift`, `ctrl`, `alt`, `left`, `up`,
  `right`, `down`, `f1`, and so on. The buttons of the mouse are `mouse-left`, `mouse-right`, and `mouse-middle`.
- `--window`: The window, named as for `record`.
- `--real`: Use the real mouse and keyboard, with the window in front. See below.
- `--idle-seconds`: With `--real`, how long nobody may have touched the mouse or the keyboard before it starts. Defaults to
  20.
- `--json` (library: the `SentInput` returned): what is still down, as JSON.

## In the background

The window can be covered, and the user goes on using the computer. What is `down` stays down after the command, so you can
look at the window meanwhile, until an `up`. The mouse is one of the window's own, which starts in its middle.

Some programs take no notice of it, so look whether it did anything. Others go by where the real mouse is, such as to aim.
Then move the window with `cua-driver`, so that the mouse is over the right part of it, or use `--real`.

## With `--real`

It starts once nobody has touched the mouse or the keyboard for `--idle-seconds`, and gives up when that did not come
within another minute. The next command does not wait again if nobody has since. As soon as somebody does, or another
window comes to the front, it lets go of everything and stops, and says at which step. Look at the window then, and go on
from what it shows. Pass more `--idle-seconds` when it is interrupted again and again, and fewer when it never starts.

Nothing stays down after the command. Keep each shorter than your shell lets one run: when it is killed, a key can stay
down on the user's keyboard.

## Result

`Still down: w`, or nothing when nothing is.

Never use it on an online game, where it can count as cheating and lose the user their account.
