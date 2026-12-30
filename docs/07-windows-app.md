# Windows app

`VideoProductionSetup.exe` installs the tool on Windows and adds an app that serves the [editor](features/app.md) from the tray and opens it in the browser. Everything is installed for the current user, so Windows does not ask for an administrator.

## Install

Download [VideoProductionSetup.exe](https://github.com/DavidKoleczek/video-production-smart-tool/releases/latest/download/VideoProductionSetup.exe) and open it. The exe is not signed, so Windows warns first: choose More info, then Run anyway.

Setup asks for:

- First workspace: `Documents\Video Production` by default. Not asked when the app has workspaces already.
- Agent providers: Codex, Claude, or both. Each comes with its own runtime. The other can be installed later from the app's settings.
- Desktop shortcut, Start menu shortcut, and Start when I sign in.
- Agent Skill: installed with the [skills CLI](https://github.com/vercel-labs/skills) in `~\.agents\skills` and for each agent chosen.

Then it installs:

1. [uv](https://docs.astral.sh/uv/), when missing.
1. The tool, with `uv tool install`, replacing any manual install. `video-production` is added to `PATH`.
1. The [tools for agents](features/tools.md), as `video-production setup` does. Without a connection to GitHub or npm, each is downloaded when it is first used.
1. The first workspace, the Agent Skill, the shortcuts, and the entry in Windows' installed apps.

Last, it shows whether each agent provider is signed in. Running the installer again reinstalls with the options you choose.

The tool cannot be replaced or removed while a process is using it (such as an agent of `produce-video` or `video-production record`). Setup and updates list what is running and can wait for it or stop it.

## Tray

Opening Video Production serves the app, opens it in the browser, and adds an icon to the system tray. It serves at `http://127.0.0.1:8793` (or a remembered free port if 8793 is in use). Closing the browser tab leaves the server running, and the global [hotkey](features/app.md#recording) remains active.

Clicking the tray icon opens the app. Its menu includes:

- Stop recording: Shown while the app records (indicated by a red dot on the tray icon).
- Open
- Start when I sign in: Starts the tray app with Windows without opening the browser.
- Check for updates
- Quit: Stops and saves an active recording and exits the server. It asks first while a video is exported, since that cancels the export. Agents at work continue in the background.

The app's settings also show version and updates, Start when I sign in, installed skill agents, and an action to install a missing agent provider.

## Updates

The app checks GitHub for the latest release on startup and once a day (sending only its name and version). Available updates appear in the tray menu, in settings, and as a dot on the tray icon.

Updating downloads the new exe, verifies its SHA-256 hash against the GitHub release, reinstalls with your previous options, and restarts the app. App settings refuse to update during an active recording or export, and the tray asks before ending one.

Because the tool is bundled with the Windows app, `uv tool upgrade` finds nothing to upgrade.

## Files and registry

- `%LOCALAPPDATA%\Programs\Video Production\VideoProduction.exe`: The app, which is the same exe as setup.
- `%LOCALAPPDATA%\Video Production`: The tool's wheel, downloaded updates, the setup window's browser data, and where the skill went.
- `%LOCALAPPDATA%\video-production\tools`: The tools for agents. See [Storage](06-storage.md#downloaded-tools).
- `%APPDATA%\video-production\windows-app.json`: The app's port, beside the tool's own settings.
- `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoProduction`: Lists it in Windows' installed apps.
- `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, value `VideoProduction`: Only while Start when I sign in is on.

## Uninstall

Uninstall Video Production from Windows' installed apps. It removes the app, the tool, the tools for agents, the Agent Skill, and the shortcuts. It keeps the workspaces and their videos, the tool's settings, the sign-ins, and uv.

## Command line

```text
VideoProductionSetup.exe --install [--workspace <dir>] [--agent-provider codex|claude]... [--desktop-shortcut]
                                   [--start-menu-shortcut] [--start-at-sign-in]
VideoProductionSetup.exe --uninstall [--quiet]
```

- `--install`: Runs unattended with the given options. Installs both agent providers unless `--agent-provider` is specified. Updates the Agent Skill if already installed.
- `--uninstall`: Prompts to confirm unless `--quiet` is passed.
- `--install` and `--uninstall --quiet` fail if a tool process is running and list it.

In PowerShell, add `| Out-Host` to wait for the exe and see what it prints.
