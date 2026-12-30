# Contributing to Video Production

## Development Setup

### Prerequisites

Install:

- [Git](https://git-scm.com/)
- [uv](https://docs.astral.sh/uv/getting-started/installation/): Manages Python environments
- [prek](https://github.com/j178/prek): Used for precommit hooks. Recommended to install through PyPI/uv with `uv tool install prek`. Use `uv tool upgrade prek` to update it.
- [Node.js](https://nodejs.org/) 22+ and [pnpm](https://pnpm.io/installation), optional: needed for `app/` and `site/website/`.
- [Rust](https://rustup.rs/), optional: needed for `windows/`.

### Initial Setup

1. Clone this repository and change into it.

1. Run the development installation script (sets up the uv env, precommit hooks, the app's dependencies, the Windows app's crates, the `reference/` clones, and the `site/` worktree for the `website` branch):

   ```bash
   uv run setup-for-dev.py
   ```

   Pass `--no-website` to skip mounting `site/` and installing website dependencies.

### Essential Development Commands

*Commands should be run from the repository root, unless otherwise specified.*

#### Precommit hooks

Setup precommit hooks (`--allow-missing-config` lets commits inside the `site/` worktree succeed while keeping hooks active on `main`):

```bash
prek install --allow-missing-config
```

Run precommit hooks manually:

```bash
prek run --all-files
```

#### Python Library Development

Create uv virtual environment and install dependencies:

```bash
uv sync --frozen --all-extras --all-groups
```

To update dependencies and the lock file:

```bash
uv sync -U --all-extras --all-groups
```

Lint code:

```bash
uv run ruff check --fix --config pyproject.toml
```

Format code (also formats code blocks in .md files):

```bash
uv run ruff format --config pyproject.toml
```

Type check:

```bash
uv run ty check .
```

Run tests:

```bash
uv run pytest
```

They run in parallel. A new test that starts a process or waits out real time gets a marker registered in `pyproject.toml` with the code it covers, and that marker goes in a `-m "not (...)"` in `addopts`, so it runs only when named:

```bash
uv run pytest -m <marker>              # one marker's tests
uv run pytest -m "not none"            # every test
uv run pytest -n 0 tests/test_skill.py # in one process, as for a debugger
```

#### App Development

`app/` holds the app's frontend: Vite, TypeScript, React, and Tailwind, in three pages.

- `index.html` is the app. Its features are in `app/src/features/`, and what they do to a video is in `app/src/timeline/` as plain functions with tests.
- `stage.html` draws a video at any moment, for the app to show in a frame. It is served on an origin of its own, so the code in a component reaches neither the app nor its server.
- `export.html` draws a video frame by frame into a file, in a hidden browser, with the code of the stage.

They are compiled to `src/video_production/capabilities/app/static/` and committed, so the tool installs and runs with no Node present.
The `app` precommit hooks each run one step through `uv run build-app.py` whenever `app/` changes. Without pnpm they say so and pass.

The tools the app calls are the rows of `VIEW_TOOLS` in `src/video_production/capabilities/app/view_tools.py`. `app/src/connection/api.gen.ts` is written from them, so change a tool there and never in the generated file.

The design tokens, light and dark, are in `app/src/styles/theme.css`, and `app/src/styles/index.css` maps them into Tailwind, so classes name only tokens.

Install dependencies (also done by `setup-for-dev.py` when pnpm is present):

```bash
pnpm --dir app install --frozen-lockfile
```

Serve the app, then rebuild after a change and reload the browser. The build does not type check:

```bash
uv run video-production app --port 5199
pnpm --dir app build
```

Lint, format, type check, and test:

```bash
pnpm --dir app check
```

Write the types again, check, and compile everything into the package:

```bash
uv run build-app.py
```

#### Windows App

`windows/` holds the Windows installer and app described in [docs/07-windows-app.md](docs/07-windows-app.md).

Format, lint, test, and build `windows/target/release/VideoProductionSetup.exe`:

```bash
uv run build-windows.py
```

To try the exe without installing anything for real, use `--sandbox` and everything will be installed into that folder instead. The registry entries go to `HKCU\Software\VideoProductionSandbox`, which Windows ignores. uv's cache and Pythons are shared with the machine, so the tool isn't downloaded again, though the tools for agents are.

```powershell
# Open setup
windows\target\release\VideoProductionSetup.exe --sandbox temp\windows-sandbox
# Or install without the window. `| Out-Host` makes PowerShell wait for the exe and show what it prints
windows\target\release\VideoProductionSetup.exe --sandbox temp\windows-sandbox --install --workspace temp\windows-sandbox\workspace --desktop-shortcut | Out-Host
# Open the app, which stays in the tray until Quit
temp\windows-sandbox\install\VideoProduction.exe --sandbox temp\windows-sandbox
# Uninstall
windows\target\release\VideoProductionSetup.exe --sandbox temp\windows-sandbox --uninstall --quiet | Out-Host
```

Without `--sandbox`, the same commands install and uninstall for real.

The app looks for a newer version on GitHub. To try an update in the sandbox, set `VIDEO_PRODUCTION_SANDBOX_RELEASE` to an address that answers as GitHub's API does for a repository's latest release. It is read only in a sandbox.

In VS Code, the `Windows app (sandbox)` launch configuration debugs setup in the sandbox, and `Windows app tray (sandbox)` debugs the app once it is installed there.

#### Website

The website (`site/website/`) lives on the orphan `website` branch rather than `main`, keeping media and website assets out of tool installs. Locally, `website` is mounted as a gitignored worktree at `site/`.

`uv run setup-for-dev.py` mounts `site/` by default. To mount it manually:

```bash
git fetch origin website:website
git worktree add site website
```

`site/website/` is a standalone [Astro](https://docs.astro.build) site for GitHub Pages. Use its npm scripts rather than invoking `astro` directly:

```bash
pnpm --dir site/website install --frozen-lockfile

# Serve locally at http://localhost:4321/video-production-smart-tool/
pnpm --dir site/website dev

# Build to site/website/dist/ and preview
pnpm --dir site/website build
pnpm --dir site/website preview
```

Pushing to the `website` branch builds and deploys `website/dist/` via `site/.github/workflows/website.yml` (with GitHub Pages source set to GitHub Actions and `website` allowed in the `github-pages` environment). The workflow can also be triggered manually from the GitHub Actions tab.

Commit and push website changes from inside `site/` so they go to the `website` branch:

```bash
git -C site status
git -C site add .
git -C site commit -m "update website"
git -C site push origin website
```

#### Releases

A release is made when the version changes on main. Bump it, set the same version in `src/video_production/SMART_TOOL.md`, commit those with `pyproject.toml` and `uv.lock`, and push:

```bash
uv version --bump patch
```

The Release workflow checks that `uv.lock`, the app's types, and the app's committed build are current, builds `VideoProductionSetup.exe`, and publishes it as the release `v<version>`. It doesn't run the tests or the other checks, so run those before pushing. Installed apps offer the update within a day.

#### Dependencies

`.agents/skills/dependency-update/SKILL.md` updates the Python and Windows app dependencies and the release workflow's actions, within their cooldown and caps. Ask an agent to run the dependency-update skill. It is marked internal, so `npx skills add` leaves it out for people installing the tool's skill.

#### References

`reference/` holds gitignored clones of the repositories worth reading while developing this tool. `uv run setup-for-dev.py` clones any that are missing and moves the rest to the latest commit of their branch, keeping local edits.

Update only the references, which takes seconds:

```bash
uv run setup-for-dev.py --update
```

#### Conformance

Run the spec's [conformance kit](https://github.com/microsoft/amplifier-smart-tools/tree/main/conformance) against this repository.
The outer `uv run` puts this project's `video-production` on `PATH` for the kit to invoke; the inner one runs the kit with its own inline dependencies:

```bash
uv run -- uv run --no-project https://raw.githubusercontent.com/microsoft/amplifier-smart-tools/main/conformance/run.py .
```
