from __future__ import annotations

import os
import subprocess

import backup_manager
from backup_manager import GitBackupManager


def test_backup_manager_gitignore_excludes_env(tmp_path, monkeypatch):
    def fake_run(args, cwd=None, check=False, capture_output=False, text=False, encoding=None, timeout=None):
        if args[-1] == "init":
            (tmp_path / ".git").mkdir(exist_ok=True)
        return subprocess.CompletedProcess(args=args, returncode=0, stdout="", stderr="")

    monkeypatch.setattr(backup_manager, "is_git_available", lambda: True)
    monkeypatch.setattr(backup_manager.subprocess, "run", fake_run)

    GitBackupManager(str(tmp_path))

    gitignore = (tmp_path / ".gitignore").read_text(encoding="utf-8")
    assert ".env" in gitignore
    assert ".env.*" in gitignore
    assert "!.env.example" in gitignore


def _run_git(project_root, *args):
    git = ["git", "-c", "core.longpaths=true"] if os.name == "nt" else ["git"]
    return subprocess.run(
        [*git, *args],
        cwd=project_root,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )


def _configure_git_identity(project_root):
    assert _run_git(project_root, "config", "user.name", "Test Author").returncode == 0
    assert _run_git(project_root, "config", "user.email", "author@example.com").returncode == 0


def test_backup_aborts_when_git_commit_fails_without_identity(tmp_path, monkeypatch, capsys):
    isolated_home = tmp_path / "home"
    isolated_home.mkdir()
    project_root = tmp_path / "project"
    project_root.mkdir()

    monkeypatch.setenv("HOME", str(isolated_home))
    monkeypatch.setenv("USERPROFILE", str(isolated_home))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")

    assert _run_git(project_root, "init", "-b", "main").returncode == 0
    assert _run_git(project_root, "config", "--local", "user.useConfigOnly", "true").returncode == 0
    _run_git(project_root, "config", "--local", "--unset", "user.name")
    _run_git(project_root, "config", "--local", "--unset", "user.email")

    manuscript_dir = project_root / "正文"
    manuscript_dir.mkdir()
    (manuscript_dir / "第0001章-test.md").write_text("正文", encoding="utf-8")

    manager = GitBackupManager(str(project_root))

    assert manager.backup(1, "身份缺失") is False

    output = capsys.readouterr().out
    assert "备份失败" in output
    assert _run_git(project_root, "rev-parse", "--verify", "ch0001").returncode != 0


def test_rollback_restores_files_on_current_branch_with_new_commit(tmp_path, monkeypatch):
    project_root = tmp_path / "project"
    if os.name == "nt":
        monkeypatch.setenv("GIT_CONFIG_COUNT", "1")
        monkeypatch.setenv("GIT_CONFIG_KEY_0", "core.longpaths")
        monkeypatch.setenv("GIT_CONFIG_VALUE_0", "false")
        padding = max(1, 242 - len(str(project_root)) - len("/long-"))
        project_root = project_root / ("long-" + "p" * padding)
    project_root.mkdir(parents=True)
    assert _run_git(project_root, "init", "-b", "main").returncode == 0
    _configure_git_identity(project_root)

    manuscript_dir = project_root / "正文"
    manuscript_dir.mkdir()
    chapter_file = manuscript_dir / "第0001章-test.md"

    chapter_file.write_text("第一版", encoding="utf-8")
    state_file = project_root / "state.json"
    state_file.write_text('{"current_chapter": 1}', encoding="utf-8")
    manager = GitBackupManager(str(project_root))
    assert manager.backup(1) is True
    assert _run_git(project_root, "rev-parse", "--verify", "ch0001").returncode == 0

    chapter_file.write_text("第二版", encoding="utf-8")
    later_chapter = manuscript_dir / "第0002章.md"
    later_chapter.write_text("后来新增的正文", encoding="utf-8")
    state_file.write_text('{"current_chapter": 2}', encoding="utf-8")
    assert manager.backup(2) is True
    assert _run_git(project_root, "rev-parse", "--verify", "ch0002").returncode == 0
    before_count = int(_run_git(project_root, "rev-list", "--count", "HEAD").stdout.strip())

    assert manager.rollback(1) is True

    assert _run_git(project_root, "symbolic-ref", "--short", "HEAD").stdout.strip() == "main"
    assert chapter_file.read_text(encoding="utf-8") == "第一版"
    assert state_file.read_text(encoding="utf-8") == '{"current_chapter": 1}'
    assert not later_chapter.exists()
    assert _run_git(project_root, "diff", "--exit-code", "ch0001", "HEAD").returncode == 0
    after_count = int(_run_git(project_root, "rev-list", "--count", "HEAD").stdout.strip())
    assert after_count == before_count + 1
    assert "rollback: 恢复到 ch0001 备份点" in _run_git(project_root, "log", "-1", "--format=%s").stdout


def test_rollback_refuses_unbacked_changes(tmp_path):
    assert _run_git(tmp_path, "init", "-b", "main").returncode == 0
    _configure_git_identity(tmp_path)
    chapter = tmp_path / "chapter.md"
    chapter.write_text("first", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    chapter.write_text("second", encoding="utf-8")
    assert manager.backup(2)

    chapter.write_text("staged edits", encoding="utf-8")
    assert _run_git(tmp_path, "add", "chapter.md").returncode == 0
    chapter.write_text("unstaged edits", encoding="utf-8")
    untracked = tmp_path / "new-draft.md"
    untracked.write_text("untracked edits", encoding="utf-8")
    before = _run_git(tmp_path, "status", "--porcelain").stdout

    assert manager.rollback(1) is False
    assert _run_git(tmp_path, "status", "--porcelain").stdout == before
    assert _run_git(tmp_path, "show", ":chapter.md").stdout == "staged edits"
    assert chapter.read_text(encoding="utf-8") == "unstaged edits"
    assert untracked.read_text(encoding="utf-8") == "untracked edits"
    assert _run_git(tmp_path, "rev-parse", "HEAD").stdout == _run_git(tmp_path, "rev-parse", "ch0002").stdout


def test_rollback_preserves_ignored_file_that_conflicts_with_backup(tmp_path):
    assert _run_git(tmp_path, "init", "-b", "main").returncode == 0
    _configure_git_identity(tmp_path)
    chapter = tmp_path / "chapter.md"
    chapter.write_text("first", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    chapter.unlink()
    (tmp_path / ".gitignore").write_text("chapter.md\n", encoding="utf-8")
    assert manager.backup(2)
    chapter.write_text("unbacked ignored draft", encoding="utf-8")
    assert not _run_git(tmp_path, "status", "--porcelain").stdout

    assert manager.rollback(1) is False
    assert chapter.read_text(encoding="utf-8") == "unbacked ignored draft"
    assert _run_git(tmp_path, "rev-parse", "HEAD").stdout == _run_git(tmp_path, "rev-parse", "ch0002").stdout


def test_rollback_reverts_its_writes_if_commit_fails(tmp_path, monkeypatch):
    assert _run_git(tmp_path, "init", "-b", "main").returncode == 0
    _configure_git_identity(tmp_path)
    chapter = tmp_path / "chapter.md"
    chapter.write_text("first", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    chapter.write_text("second", encoding="utf-8")
    assert manager.backup(2)
    real_run = manager._run_git_command

    def fail_commit(args, check=True):
        if args[0] == "commit":
            return False, "", "simulated commit failure"
        return real_run(args, check)

    monkeypatch.setattr(manager, "_run_git_command", fail_commit)
    assert manager.rollback(1) is False
    assert chapter.read_text(encoding="utf-8") == "second"
    assert not _run_git(tmp_path, "status", "--porcelain").stdout
    assert _run_git(tmp_path, "rev-parse", "HEAD").stdout == _run_git(tmp_path, "rev-parse", "ch0002").stdout


def test_backup_creates_recovery_point_without_content_changes(tmp_path):
    assert _run_git(tmp_path, "init", "-b", "main").returncode == 0
    _configure_git_identity(tmp_path)
    (tmp_path / "chapter.md").write_text("first", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)

    assert manager.backup(2)
    second = _run_git(tmp_path, "rev-parse", "--verify", "refs/tags/ch0002")
    assert second.returncode == 0
    assert second.stdout == _run_git(tmp_path, "rev-parse", "HEAD").stdout
    assert second.stdout == _run_git(tmp_path, "rev-parse", "ch0001").stdout


def test_failed_recovery_point_update_preserves_previous_tag(tmp_path, monkeypatch):
    assert _run_git(tmp_path, "init", "-b", "main").returncode == 0
    _configure_git_identity(tmp_path)
    chapter = tmp_path / "chapter.md"
    chapter.write_text("first", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    previous = _run_git(tmp_path, "rev-parse", "ch0001").stdout
    chapter.write_text("second", encoding="utf-8")
    real_run = manager._run_git_command

    def fail_tag_write(args, check=True):
        if args[0] == "tag" and "-d" not in args:
            return False, "", "simulated tag write failure"
        return real_run(args, check)

    monkeypatch.setattr(manager, "_run_git_command", fail_tag_write)
    assert manager.backup(1) is False
    assert _run_git(tmp_path, "rev-parse", "--verify", "refs/tags/ch0001").stdout == previous
    monkeypatch.setattr(manager, "_run_git_command", real_run)
    assert manager.backup(1)
    assert _run_git(tmp_path, "rev-parse", "ch0001").stdout == _run_git(tmp_path, "rev-parse", "HEAD").stdout


def test_local_backup_copies_manuscript_when_git_unavailable(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: False)

    webnovel_dir = tmp_path / ".webnovel"
    manuscript_dir = tmp_path / "正文"
    studio_manuscript = tmp_path / "小说_故事" / "第0001章" / "第0001章.md"
    outline_dir = tmp_path / "大纲"
    settings_dir = tmp_path / "设定集"
    webnovel_dir.mkdir()
    manuscript_dir.mkdir()
    outline_dir.mkdir()
    settings_dir.mkdir()
    (webnovel_dir / "state.json").write_text('{"current_chapter": 1}', encoding="utf-8")
    (manuscript_dir / "第0001章-x.md").write_text("正文内容", encoding="utf-8")
    studio_manuscript.parent.mkdir(parents=True)
    studio_manuscript.write_text("工作台正文", encoding="utf-8")
    (outline_dir / "第0001章.md").write_text("大纲内容", encoding="utf-8")
    (settings_dir / "人物.md").write_text("设定内容", encoding="utf-8")

    manager = GitBackupManager(str(tmp_path))

    assert manager.backup(1) is True

    snapshots = sorted((webnovel_dir / "backups").glob("snapshot_ch0001_*"))
    assert len(snapshots) == 1
    snapshot = snapshots[0]
    assert (snapshot / "正文" / "第0001章-x.md").read_text(encoding="utf-8") == "正文内容"
    assert (snapshot / studio_manuscript.relative_to(tmp_path)).read_text(encoding="utf-8") == "工作台正文"
    assert (snapshot / "大纲" / "第0001章.md").read_text(encoding="utf-8") == "大纲内容"
    assert (snapshot / "设定集" / "人物.md").read_text(encoding="utf-8") == "设定内容"
    assert (snapshot / ".webnovel" / "state.json").read_text(encoding="utf-8") == '{"current_chapter": 1}'

    for chapter in range(2, 13):
        assert manager.backup(chapter) is True

    snapshots = sorted((webnovel_dir / "backups").glob("snapshot_ch*"))
    assert len(snapshots) == 10
    assert snapshot not in snapshots
    studio_manuscript.write_text("重修早期章节", encoding="utf-8")
    assert manager.backup(1)
    latest, = (webnovel_dir / "backups").glob("snapshot_ch0001_*")
    assert (latest / studio_manuscript.relative_to(tmp_path)).read_text(encoding="utf-8") == "重修早期章节"
    assert len(list((webnovel_dir / "backups").glob("snapshot_ch*"))) == 10


def test_local_backup_copy_failure_keeps_the_existing_snapshot(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: False)
    state_file = tmp_path / ".webnovel" / "state.json"
    state_file.parent.mkdir()
    state_file.write_text("{}", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    backup_dir = state_file.parent / "backups"
    before = list(backup_dir.iterdir())

    def fail_copy(*args, **kwargs):
        raise OSError("simulated copy failure")

    monkeypatch.setattr(backup_manager.shutil, "copy2", fail_copy)
    assert manager.backup(2) is False
    assert list(backup_dir.iterdir()) == before


def test_local_backup_can_be_listed_and_restored_without_losing_current_drafts(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: False)
    manuscript = tmp_path / "小说_故事"
    manuscript.mkdir()
    chapter = manuscript / "one.md"
    state = tmp_path / ".webnovel" / "state.json"
    state.parent.mkdir()
    chapter.write_text("first", encoding="utf-8")
    state.write_text('{"chapter": 1}', encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    chapter.write_text("later saved first", encoding="utf-8")
    assert manager.backup(1)
    chapter.write_text("current draft", encoding="utf-8")
    (manuscript / "two.md").write_text("second draft", encoding="utf-8")
    state.write_text('{"chapter": 2}', encoding="utf-8")
    unrelated = tmp_path / "unrelated.md"
    unrelated.write_text("outside snapshot", encoding="utf-8")

    manager.list_backups()
    output = capsys.readouterr().out
    assert "本地快照" in output
    assert "snapshot_ch0001_" in output
    assert manager.rollback(1)
    assert chapter.read_text(encoding="utf-8") == "later saved first"
    assert state.read_text(encoding="utf-8") == '{"chapter": 1}'
    assert unrelated.read_text(encoding="utf-8") == "outside snapshot"
    assert not (manuscript / "two.md").exists()
    preserved, = (state.parent / "backups").glob("restore-before-*")
    assert (preserved / chapter.relative_to(tmp_path)).read_text(encoding="utf-8") == "current draft"
    assert (preserved / manuscript.relative_to(tmp_path) / "two.md").is_file()
    assert (preserved / state.relative_to(tmp_path)).read_text(encoding="utf-8") == '{"chapter": 2}'


def test_local_restore_reverts_failed_install(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: False)
    chapter = tmp_path / "chapters" / "one.md"
    state = tmp_path / ".webnovel" / "state.json"
    chapter.parent.mkdir()
    state.parent.mkdir()
    chapter.write_text("old draft", encoding="utf-8")
    state.write_text("old state", encoding="utf-8")
    manager = GitBackupManager(str(tmp_path))
    assert manager.backup(1)
    chapter.write_text("current draft", encoding="utf-8")
    state.write_text("current state", encoding="utf-8")
    original_rename = type(state).rename

    def fail_state_install(source, target):
        if target == state and source.parent.parent.name.startswith(".restore-"):
            raise OSError("simulated install failure")
        return original_rename(source, target)

    monkeypatch.setattr(type(state), "rename", fail_state_install)
    assert manager.rollback(1) is False
    assert chapter.read_text(encoding="utf-8") == "current draft"
    assert state.read_text(encoding="utf-8") == "current state"


def test_cli_restores_local_snapshot_if_state_is_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: False)
    state = tmp_path / ".webnovel" / "state.json"
    state.parent.mkdir()
    state.write_text('{"chapter": 1}', encoding="utf-8")
    assert GitBackupManager(str(tmp_path)).backup(1)
    state.unlink()

    # Installing Git later must not create a repository during lookup.
    monkeypatch.setattr(backup_manager, "is_git_available", lambda: True)
    monkeypatch.setattr(backup_manager.sys, "argv", [
        "backup_manager.py", "--project-root", str(tmp_path), "--rollback", "1"
    ])
    backup_manager.main()
    assert state.read_text(encoding="utf-8") == '{"chapter": 1}'
    assert not (tmp_path / ".git").exists()
