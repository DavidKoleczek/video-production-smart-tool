`cua-driver` runs [cua-driver](https://github.com/trycua/cua), which operates desktop apps in the background, while the
user goes on using the computer. Start with its own guide, the `SKILL.md` in the folder that the first of these prints:

```bash
video-production cua-driver skills path
video-production cua-driver call list_windows '{"session": "demo"}'
video-production cua-driver stop
```

```python
from video_production.lib import run_tool

run_tool("cua-driver", ["call", "list_windows", '{"session": "demo"}'], capture=True).output
```

`ARGS` go to it as they are. What differs from its guide: there is nothing to install, and its service starts by itself,
without the pointer it draws on the screen.
`stop` ends that when the task is done. It works on Windows only so far.
