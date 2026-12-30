"""
Check and build the Windows app, when the tools to do so are present.

The exe under `windows/target/` is not committed; a release builds it. Rust is needed only to change the Windows app,
and it only builds on Windows; without cargo, or anywhere else, this script says so and exits 0, so
`prek run --all-files` passes for everyone who doesn't work on it.

Arguments name the steps to run, so each precommit hook runs one step; with none it runs all.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

WINDOWS = Path(__file__).parent / "windows"
STEPS = {
    "format": "fmt",
    "lint": "clippy --all-targets --locked -- -D warnings",
    "test": "test --locked",
    "build": "build --release --locked --message-format=json-render-diagnostics",
}


def main() -> None:
    if sys.platform != "win32":
        print("Not on Windows; skipping the Windows app, which only builds there.")
        return
    cargo = shutil.which("cargo")
    if cargo is None:
        print("cargo not found; skipping the Windows app. Install Rust only to change it (see CONTRIBUTING.md).")
        return
    for step in sys.argv[1:] or STEPS:
        # Run from the crate's folder, which is where rustup looks for the toolchain it pins.
        command = [cargo, *STEPS[step].split()]
        if step == "build":
            build(command)
        else:
            subprocess.run(command, cwd=WINDOWS, check=True)


def build(command: list[str]) -> None:
    """Keep the builder's paths out of the file and line information in Rust panic messages."""
    roots = {"home": Path.home(), "source": WINDOWS.parent.resolve()}
    for name in ("CARGO_HOME", "RUSTUP_HOME", "CARGO_TARGET_DIR"):
        if folder := os.environ.get(name):
            roots[name.lower()] = (WINDOWS / folder).resolve()
    flags = os.environ.get("CARGO_ENCODED_RUSTFLAGS", "\x1f".join(os.environ.get("RUSTFLAGS", "").split()))
    remap = [f"--remap-path-prefix={path}=/{label}" for label, path in roots.items()]
    environment = {**os.environ, "CARGO_ENCODED_RUSTFLAGS": "\x1f".join(filter(None, [flags, *remap]))}
    result = subprocess.run(command, cwd=WINDOWS, env=environment, stdout=subprocess.PIPE, check=True)
    for line in result.stdout.splitlines():
        item = json.loads(line)
        if (
            item["reason"] == "compiler-artifact"
            and item["target"]["name"] == "VideoProductionSetup"
            and (exe := item.get("executable"))
        ):
            check_paths(Path(exe), list(roots.values()))
            return
    raise SystemExit("Cargo did not report the Windows installer. Check the target in windows/Cargo.toml.")


def check_paths(exe: Path, roots: list[Path]) -> None:
    """Check the actual release artifact, including Windows wide strings."""
    contents = exe.read_bytes().lower()
    for root in roots:
        for prefix in (str(root), root.as_posix()):
            for encoding in ("utf-8", "utf-16-le"):
                if prefix.encode(encoding).lower() in contents:
                    raise SystemExit(
                        f"{exe.name} contains a local build path. Check the Rust path mappings before publishing."
                    )


if __name__ == "__main__":
    main()
