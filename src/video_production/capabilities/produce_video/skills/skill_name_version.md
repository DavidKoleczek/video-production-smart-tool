`name-version` is for an agent that `produce-video` started. What it changed is saved as a version once it is done, and this
says what that version is called, so the user can tell the versions of a video apart.

```bash
video-production name-version --name "Bigger yellow title"
```

```python
from video_production.lib import name_version

name_version(name="Bigger yellow title")
```

## Arguments

- `--name`: What changed, in a few words.
- `--workspace`: The top-level directory of the user's project. Defaults to the working directory.

## Result

The name the version will have. Run it again to change the name.
