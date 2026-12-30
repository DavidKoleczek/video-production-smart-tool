`agent-browser` runs [agent-browser](https://github.com/vercel-labs/agent-browser), which operates web pages. Start with
its own guide:

```bash
video-production agent-browser skills get core
video-production agent-browser --session demo open http://localhost:5173
video-production agent-browser --session demo close
```

```python
from video_production.lib import run_tool

run_tool("agent-browser", ["skills", "get", "core"], capture=True).output
```

`ARGS` go to it as they are. What differs from its guide:

- There is nothing to install. It uses the Chrome or Edge that is there.
- The browser is hidden and silent, and has none of the user's sign-ins.

Name a `--session` for the task, and `close` it when done. `video-production record --web <session>` records its page, in 4K
and with its sound, which its own `record` does not. It works on Windows only so far.
