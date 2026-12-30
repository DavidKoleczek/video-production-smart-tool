from pathlib import Path
import runpy

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("encoding", ["utf-8", "utf-16-le"])
def test_release_refuses_a_build_path(tmp_path: Path, encoding: str) -> None:
    check = runpy.run_path(str(ROOT / "build-windows.py"))["check_paths"]
    exe = tmp_path / "setup.exe"
    profile = tmp_path / "Editor"
    exe.write_bytes(b"panic at /home/.cargo/src/lib.rs")
    check(exe, [profile])
    for prefix in (str(profile), profile.as_posix()):
        exe.write_bytes(b"panic at " + f"{prefix.lower()}/.cargo/src/lib.rs".encode(encoding))
        with pytest.raises(SystemExit, match="local build path"):
            check(exe, [profile])
