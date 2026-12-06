from __future__ import annotations

import os
import sys
from pathlib import Path


def test_pytest_isolates_user_claude_home() -> None:
    workspace_root = Path(__file__).resolve().parents[3]
    test_tmp_root = (workspace_root / ".tmp" / "pytest").resolve()
    configured_home = Path(os.environ.get("WEBNOVEL_CLAUDE_HOME", "")).resolve()

    assert configured_home.is_relative_to(test_tmp_root)
    assert configured_home != (Path.home() / ".claude").resolve()


def test_tmp_projects_do_not_overwrite_workspace_pointer(tmp_path: Path) -> None:
    scripts_dir = Path(__file__).resolve().parents[1]
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))

    from project_locator import write_current_project_pointer

    project_root = tmp_path / "book"
    (project_root / ".webnovel").mkdir(parents=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    workspace_pointer = Path(__file__).resolve().parents[3] / ".claude" / ".webnovel-current-project"
    original_pointer = workspace_pointer.read_bytes() if workspace_pointer.is_file() else None
    try:
        pointer_file = write_current_project_pointer(project_root)

        assert pointer_file is None
        if original_pointer is None:
            assert not workspace_pointer.exists()
        else:
            assert workspace_pointer.read_bytes() == original_pointer
    finally:
        if original_pointer is None:
            workspace_pointer.unlink(missing_ok=True)
        else:
            workspace_pointer.write_bytes(original_pointer)
