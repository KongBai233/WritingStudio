#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import sys
from pathlib import Path

import pytest


def _ensure_scripts_on_path() -> None:
    scripts_dir = Path(__file__).resolve().parents[2]
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))


@pytest.fixture(autouse=True)
def isolate_project_locator_environment(monkeypatch, tmp_path):
    monkeypatch.delenv("WEBNOVEL_PROJECT_ROOT", raising=False)
    monkeypatch.delenv("CLAUDE_PROJECT_DIR", raising=False)
    monkeypatch.setenv("WEBNOVEL_CLAUDE_HOME", str(tmp_path / "empty-claude-home"))


def test_resolve_project_root_prefers_cwd_project(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    (tmp_path / ".git").mkdir(parents=True, exist_ok=True)
    project_root = tmp_path / "workspace"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    resolved = resolve_project_root(cwd=project_root)
    assert resolved == project_root.resolve()


def test_resolve_project_root_stops_at_git_root(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    repo_root = tmp_path / "repo"
    (repo_root / ".git").mkdir(parents=True, exist_ok=True)

    nested = repo_root / "sub" / "dir"
    nested.mkdir(parents=True, exist_ok=True)

    outside_project = tmp_path / "outside_project"
    (outside_project / ".webnovel").mkdir(parents=True, exist_ok=True)
    (outside_project / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    try:
        resolve_project_root(cwd=nested)
        assert False, "Expected FileNotFoundError when only parent outside git root has project"
    except FileNotFoundError:
        pass


def test_resolve_project_root_finds_default_subdir_within_git_root(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    repo_root = tmp_path / "repo"
    (repo_root / ".git").mkdir(parents=True, exist_ok=True)

    default_project = repo_root / "webnovel-project"
    (default_project / ".webnovel").mkdir(parents=True, exist_ok=True)
    (default_project / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    nested = repo_root / "sub" / "dir"
    nested.mkdir(parents=True, exist_ok=True)

    resolved = resolve_project_root(cwd=nested)
    assert resolved == default_project.resolve()


def test_resolve_project_root_uses_workspace_pointer(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root, write_current_project_pointer

    workspace = tmp_path / "workspace"
    (workspace / ".claude").mkdir(parents=True, exist_ok=True)

    project_root = workspace / "凡人资本论"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    pointer_file = write_current_project_pointer(project_root, workspace_root=workspace)
    assert pointer_file is not None
    assert pointer_file.is_file()

    resolved = resolve_project_root(cwd=workspace)
    assert resolved == project_root.resolve()


def test_resolve_project_root_ignores_user_level_pointer_during_implicit_search(tmp_path, monkeypatch):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    user_home = tmp_path / "user-home"
    user_claude_home = user_home / ".claude"
    user_claude_home.mkdir(parents=True, exist_ok=True)
    monkeypatch.delenv("WEBNOVEL_CLAUDE_HOME", raising=False)
    monkeypatch.setenv("CLAUDE_HOME", str(user_claude_home))

    previous_project = tmp_path / "previous-project"
    (previous_project / ".webnovel").mkdir(parents=True, exist_ok=True)
    (previous_project / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")
    (user_claude_home / ".webnovel-current-project").write_text(
        str(previous_project), encoding="utf-8"
    )

    unrelated_cwd = user_home / "Documents" / "scratch"
    unrelated_cwd.mkdir(parents=True, exist_ok=True)

    with pytest.raises(FileNotFoundError):
        resolve_project_root(cwd=unrelated_cwd)


def test_write_current_project_pointer_ignores_user_level_claude_home(tmp_path, monkeypatch):
    _ensure_scripts_on_path()

    from project_locator import write_current_project_pointer

    user_home = tmp_path / "user-home"
    user_claude_home = user_home / ".claude"
    user_claude_home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("WEBNOVEL_CLAUDE_HOME", str(user_claude_home))

    project_root = user_home / "Novels" / "current-project"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")
    unrelated_cwd = user_home / "Documents" / "scratch"
    unrelated_cwd.mkdir(parents=True, exist_ok=True)
    monkeypatch.chdir(unrelated_cwd)

    pointer_file = write_current_project_pointer(project_root)

    assert pointer_file is None
    assert not (user_claude_home / ".webnovel-current-project").exists()


def test_resolve_project_root_ignores_home_registry_without_workspace_context(tmp_path, monkeypatch):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root, update_global_registry_current_project

    user_home = tmp_path / "user-home"
    user_claude_home = user_home / ".claude"
    user_claude_home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("WEBNOVEL_CLAUDE_HOME", str(user_claude_home))

    previous_project = tmp_path / "previous-project"
    (previous_project / ".webnovel").mkdir(parents=True, exist_ok=True)
    (previous_project / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")
    update_global_registry_current_project(
        workspace_root=user_home,
        project_root=previous_project,
    )

    unrelated_cwd = user_home / "Documents" / "scratch"
    unrelated_cwd.mkdir(parents=True, exist_ok=True)

    with pytest.raises(FileNotFoundError):
        resolve_project_root(cwd=unrelated_cwd)


def test_resolve_project_root_keeps_explicit_project_root_authoritative(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    project_root = tmp_path / "explicit-project"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")
    unrelated_cwd = tmp_path / "unrelated"
    unrelated_cwd.mkdir(parents=True, exist_ok=True)

    resolved = resolve_project_root(str(project_root), cwd=unrelated_cwd)

    assert resolved == project_root.resolve()


def test_resolve_project_root_keeps_workspace_local_pointer(tmp_path, monkeypatch):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    user_home = tmp_path / "user-home"
    user_claude_home = user_home / ".claude"
    user_claude_home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("WEBNOVEL_CLAUDE_HOME", str(user_claude_home))

    workspace = user_home / "workspace"
    workspace_pointer_dir = workspace / ".claude"
    workspace_pointer_dir.mkdir(parents=True, exist_ok=True)
    project_root = workspace / "current-project"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")
    (workspace_pointer_dir / ".webnovel-current-project").write_text(
        str(project_root), encoding="utf-8"
    )

    nested_cwd = workspace / "notes"
    nested_cwd.mkdir(parents=True, exist_ok=True)

    resolved = resolve_project_root(cwd=nested_cwd)

    assert resolved == project_root.resolve()


def test_resolve_project_root_explicit_workspace_uses_unique_child_project(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    workspace = tmp_path / "workspace"
    (workspace / ".git").mkdir(parents=True, exist_ok=True)
    project_root = workspace / "凡人资本论"
    (project_root / ".webnovel").mkdir(parents=True, exist_ok=True)
    (project_root / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    resolved = resolve_project_root(str(workspace))
    assert resolved == project_root.resolve()


def test_resolve_project_root_ignores_stale_pointer_and_fallbacks(tmp_path):
    _ensure_scripts_on_path()

    from project_locator import resolve_project_root

    workspace = tmp_path / "workspace"
    (workspace / ".git").mkdir(parents=True, exist_ok=True)
    (workspace / ".claude").mkdir(parents=True, exist_ok=True)
    # stale pointer
    (workspace / ".claude" / ".webnovel-current-project").write_text(
        str(workspace / "missing-project"), encoding="utf-8"
    )

    default_project = workspace / "webnovel-project"
    (default_project / ".webnovel").mkdir(parents=True, exist_ok=True)
    (default_project / ".webnovel" / "state.json").write_text("{}", encoding="utf-8")

    resolved = resolve_project_root(cwd=workspace)
    assert resolved == default_project.resolve()
