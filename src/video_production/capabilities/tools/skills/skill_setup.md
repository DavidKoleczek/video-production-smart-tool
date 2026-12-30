`setup` downloads the programs that `agent-browser`, `cua-driver`, and `record-terminal` run, into a folder of the tool's own. Run it
once after installing the tool. Without it, each is downloaded when it is first used. They work on Windows only so far.

```bash
video-production setup
```

```python
from video_production.lib import setup_tools

setup_tools()
```

- `--tool` (library: `tools`): only this one: `agent-browser`, `cua-driver`, or `vhs`, which `record-terminal` runs. Repeat it
  for several. Defaults to all.
- `--json` (library: the list of `InstalledTool` returned): print them as JSON.

It prints the name, version, and folder of each.
