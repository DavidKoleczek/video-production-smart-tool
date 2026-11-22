# Video Production Smart Tool

Creates and edits videos, including animations, movies, and GIFs.

This is a [Smart Tool](https://github.com/microsoft/amplifier-smart-tools) which is a library with a thin CLI over it.

## Installation

Prerequisites:
- [uv](https://docs.astral.sh/uv/getting-started/installation/)
- (Optional) Install the Smart Tools skill so your agent knows about Smart Tools: `npx skills add microsoft/amplifier-smart-tools`

To get started:

```bash
# Install the Agent Skill so your agent knows about it.
npx skills add DavidKoleczek/video-production-smart-tool
# Install the tool
uv tool install git+https://github.com/DavidKoleczek/video-production-smart-tool
# Check the install; needs no credentials
video-production manifest
```

To use it as a library:

```bash
uv add "video-production @ git+https://github.com/DavidKoleczek/video-production-smart-tool"
```

To update:

```bash
npx skills update video-production   # add -g for global installs
uv tool upgrade video-production
```

To uninstall:

```bash
npx skills remove video-production   # add -g for global installs
uv tool uninstall video-production
```

## Interface

```bash
# Print the tool's manifest as JSON
video-production manifest
```

See the [CLI reference](docs/02-cli.md) for every flag and the [library reference](docs/01-library.md) for the Python surface.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for details on how to set up your development environment.
