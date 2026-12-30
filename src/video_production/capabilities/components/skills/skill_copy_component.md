`copy-component` copies a component into a video as its own, to change without changing the one it came from.

```bash
video-production copy-component --video city-tour --ref builtin/title --name "Name card"
```

```python
from video_production.lib import copy_component

component = copy_component(video="city-tour", ref="builtin/title", name="Name card")
component.ref, component.directory
```

The clips that use the first still do. Have one use the copy by its ref, in the clip's `component`. `list-components
--help` says how a component is written.

## Arguments

- `--video`: The id of the video, which `list-videos` prints.
- `--ref`: The component to copy, as `list-components` prints it.
- `--name`: What to call the copy. Its folder is named after it. Defaults to the title of the one it came from.
- `--workspace`: The top-level directory of the user's project, whose `.video-production` holds the videos. Defaults to
  the working directory.
- `--json` (library: the `Component` returned): the component as JSON instead of its ref.

## Result

The ref of the copy, and then its folder.

```
local/name-card
C:\projects\film\.video-production\city-tour\components\name-card
```
