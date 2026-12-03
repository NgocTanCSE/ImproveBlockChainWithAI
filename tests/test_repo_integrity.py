"""Repository integrity checks that a reviewer would otherwise do by hand."""

from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _git(*args: str) -> str:
    result = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return result.stdout.strip()


def test_git_repository_is_not_bare() -> None:
    assert _git("rev-parse", "--is-bare-repository") == "false"


def test_git_internal_files_are_not_tracked() -> None:
    tracked = _git("ls-files").splitlines()
    forbidden = [
        path
        for path in tracked
        if path in {"HEAD", "config", "description"}
        or path.startswith("hooks/")
        or path.startswith("info/")
    ]
    assert forbidden == [], f"git internals tracked as project files: {forbidden}"


def test_build_artifacts_are_ignored() -> None:
    for path in ("backend/.venv_verify", "frontend/.next", ".pytest_cache"):
        result = subprocess.run(
            ["git", "check-ignore", "-q", path],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        assert result.returncode == 0, f"{path} is not ignored"


def test_no_fake_api_key_material_in_frontend() -> None:
    offenders = []
    for path in (ROOT / "frontend" / "src").rglob("*"):
        if path.suffix not in {".ts", ".tsx"} or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if "sentinel_live_" in text:
            offenders.append(str(path.relative_to(ROOT)))
    assert offenders == [], f"fabricated API keys shipped in: {offenders}"
