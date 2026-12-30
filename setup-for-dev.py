"""
Cross-platform script to set up a development environment for the project.
It assumes that you have installed all the prerequisites listed in CONTRIBUTING.md.

Commands:
    uv run setup-for-dev.py               Install every dependency, precommit hooks, `site/`, and `reference/`.
    uv run setup-for-dev.py --no-website  Same as above without mounting `site/` or installing website dependencies.
    uv run setup-for-dev.py --update      Only update `reference/`, which takes seconds.
"""

import argparse
from collections.abc import Callable
import concurrent.futures
from dataclasses import dataclass
from functools import partial
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).parent
REFERENCE_ROOT = ROOT / "reference"
WEBSITE_BRANCH = "website"
WEBSITE_WORKTREE = ROOT / "site"

REFERENCE_WORKERS = 6


@dataclass(frozen=True)
class Reference:
    """A GitHub repository, as `owner/name`, and the directory it is cloned into.

    The clone has only the latest commit of the default branch, with no history or tags.
    """

    repository: str
    directory: Path

    @property
    def url(self) -> str:
        return f"https://github.com/{self.repository}"


REFERENCES = [
    Reference("AcademySoftwareFoundation/OpenTimelineIO", REFERENCE_ROOT / "OpenTimelineIO"),
    Reference("AcademySoftwareFoundation/xstudio", REFERENCE_ROOT / "xstudio"),
    Reference("agentskills/agentskills", REFERENCE_ROOT / "agentskills"),
    Reference("anthropics/claude-agent-sdk-python", REFERENCE_ROOT / "claude-agent-sdk-python"),
    Reference("astral-sh/uv", REFERENCE_ROOT / "uv"),
    Reference("charmbracelet/vhs", REFERENCE_ROOT / "vhs"),
    Reference("DavidKoleczek/3d-modeling-smart-tool", REFERENCE_ROOT / "3d-modeling-smart-tool"),
    Reference("DavidKoleczek/audio-production-smart-tool", REFERENCE_ROOT / "audio-production-smart-tool"),
    Reference("DavidKoleczek/image-design-smart-tool", REFERENCE_ROOT / "image-design-smart-tool"),
    Reference("DavidKoleczek/reference-store", REFERENCE_ROOT / "reference-store"),
    Reference("FFmpeg/FFmpeg", REFERENCE_ROOT / "FFmpeg"),
    Reference("GStreamer/gstreamer", REFERENCE_ROOT / "gstreamer"),
    Reference("heygen-com/hyperframes", REFERENCE_ROOT / "hyperframes"),
    Reference("microsoft/amplifier-smart-tools", REFERENCE_ROOT / "amplifier-smart-tools"),
    Reference("modelcontextprotocol/ext-apps", REFERENCE_ROOT / "ext-apps"),
    Reference("modelcontextprotocol/python-sdk", REFERENCE_ROOT / "python-sdk"),
    Reference("obsproject/obs-studio", REFERENCE_ROOT / "obs-studio"),
    Reference("openai/codex", REFERENCE_ROOT / "codex"),
    Reference("tauri-apps/tao", REFERENCE_ROOT / "tao"),
    Reference("tauri-apps/tray-icon", REFERENCE_ROOT / "tray-icon"),
    Reference("tauri-apps/wry", REFERENCE_ROOT / "wry"),
    Reference("trycua/cua", REFERENCE_ROOT / "cua"),
    Reference("Vanilagy/mediabunny", REFERENCE_ROOT / "mediabunny"),
    Reference("vercel-labs/agent-browser", REFERENCE_ROOT / "agent-browser"),
    Reference("vercel-labs/skills", REFERENCE_ROOT / "skills"),
]


def main() -> None:
    parser = argparse.ArgumentParser(description="Set up a development environment for the project.")
    parser.add_argument("--update", action="store_true", help="only update the repositories in reference/")
    parser.add_argument(
        "--no-website",
        action="store_true",
        help="skip mounting the `website` branch worktree at `site/` and installing its dependencies",
    )
    args = parser.parse_args()
    if args.update:
        update_references(repository_tasks())
        return
    install_python_environment()
    update_references(repository_tasks())
    install_app_dependencies()
    fetch_windows_crates()
    if not args.no_website:
        setup_website_worktree()


def install_python_environment() -> None:
    run("uv", "--version")
    run("prek", "--version")
    run("uv", "sync", "--frozen", "--all-extras", "--all-groups")
    # Allow missing precommit config so commits inside the `site/` worktree work without error.
    run("prek", "install", "--allow-missing-config")


def install_app_dependencies() -> None:
    """Only when pnpm is present; the compiled app is committed, so Node is needed only to change it."""
    pnpm = shutil.which("pnpm")
    if pnpm is None:
        print("pnpm not found; skipping the app's dependencies. Install Node 22+ and pnpm to change the frontend.")
        return
    run(pnpm, "--dir", "app", "install", "--frozen-lockfile")


def fetch_windows_crates() -> None:
    """Only when cargo is present; Rust is needed only to change the Windows app."""
    cargo = shutil.which("cargo")
    if cargo is None:
        print("cargo not found; skipping the Windows app's crates. Install Rust to change the Windows app.")
        return
    # From the crate's folder, which is where rustup looks for the toolchain it pins.
    run(cargo, "fetch", "--locked", directory=ROOT / "windows")


def setup_website_worktree() -> None:
    """Mount the orphan `website` branch at `site/` and install its dependencies when pnpm is present."""
    if not WEBSITE_WORKTREE.exists():
        has_branch = subprocess.run(
            ["git", "rev-parse", "--verify", "--quiet", f"refs/heads/{WEBSITE_BRANCH}"],
            cwd=ROOT,
            capture_output=True,
        )
        if has_branch.returncode != 0:
            fetched = subprocess.run(
                ["git", "fetch", "origin", f"{WEBSITE_BRANCH}:{WEBSITE_BRANCH}"],
                cwd=ROOT,
                capture_output=True,
            )
            if fetched.returncode != 0:
                print(f"Branch `{WEBSITE_BRANCH}` not found locally or on origin; skipping `site/` worktree.")
                return
        run("git", "worktree", "add", str(WEBSITE_WORKTREE), WEBSITE_BRANCH)

    website_dir = WEBSITE_WORKTREE / "website"
    if not (website_dir / "package.json").is_file():
        return
    pnpm = shutil.which("pnpm")
    if pnpm is None:
        print("pnpm not found; skipping the website's dependencies. Install Node 22+ and pnpm to build the website.")
        return
    run(pnpm, "--dir", str(website_dir), "install", "--frozen-lockfile")


def run(*command: str, directory: Path = ROOT) -> None:
    """Run a command, forwarding its output to this process's stdout and stderr."""
    subprocess.run(command, cwd=directory, check=True)


def repository_tasks() -> dict[str, Callable[[], str]]:
    """What updates each repository, by its directory under `reference/`."""
    return {
        reference.directory.relative_to(REFERENCE_ROOT).as_posix(): partial(update_clone, reference)
        for reference in REFERENCES
    }


def update_references(tasks: dict[str, Callable[[], str]]) -> None:
    """Run the tasks that update `reference/`."""
    report(f"Updating {len(tasks)} references in {REFERENCE_ROOT}")
    failed = run_tasks(tasks)
    if failed:
        raise SystemExit(f"Could not update {', '.join(failed)}. Fix what is named above and run this script again.")
    report("The references are up to date.")


def run_tasks(tasks: dict[str, Callable[[], str]]) -> list[str]:
    """Run named tasks several at a time, reporting what each returns. Returns the names of those that failed.

    One that fails does not stop the others.
    """
    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=REFERENCE_WORKERS) as pool:
        names = {pool.submit(task): name for name, task in tasks.items()}
        for done, future in enumerate(concurrent.futures.as_completed(names), start=1):
            name = names[future]
            try:
                outcome = future.result()
            except (RuntimeError, OSError) as error:
                failed.append(name)
                outcome = f"FAILED: {error}"
            report(f"[{done}/{len(names)}] {name}: {outcome}")
    return failed


def report(message: str) -> None:
    """Print a line in one write, so lines from different threads do not run together."""
    print(f"{message}\n", end="", flush=True)


def update_clone(reference: Reference) -> str:
    """Clone a repository, or move its clone to the latest commit of its branch. Returns what was done."""
    clone = reference.directory
    if not clone.exists():
        git("clone", "--quiet", "--depth", "1", "--single-branch", "--no-tags", reference.url, str(clone))
        return f"cloned at {commit_of(clone)[:7]}"
    before = commit_of(clone)
    git("fetch", "--quiet", "--depth", "1", "--no-tags", clone=clone)
    # A shallow fetch leaves nothing to fast-forward from, so the clone is moved instead. `--keep` keeps any
    # local edits, and stops rather than overwrite one.
    git("reset", "--quiet", "--keep", "FETCH_HEAD", clone=clone)
    after = commit_of(clone)
    if before == after:
        return f"already current at {after[:7]}"
    return f"updated from {before[:7]} to {after[:7]}"


def commit_of(clone: Path) -> str:
    return git("rev-parse", "HEAD", clone=clone)


def git(*arguments: str, clone: Path = ROOT) -> str:
    """Run git in a clone, and return what it printed. A failure carries git's own message."""
    result = subprocess.run(["git", *arguments], cwd=clone, capture_output=True, text=True, encoding="utf-8")
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"git {' '.join(arguments)} failed")
    return result.stdout.strip()


if __name__ == "__main__":
    main()
