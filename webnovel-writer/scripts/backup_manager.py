#!/usr/bin/env python3
"""
Git 集成备份管理系统 (Backup Manager with Git)

核心理念：写 200万字必然会"写废设定"，需要支持任意时间点回滚。

🔧 重大升级：使用 Git 进行原子性版本控制

为什么选择 Git：
1. ✅ 原子性回滚：state.json + 正文/*.md 同时回滚，数据 100% 一致
2. ✅ 增量存储：只存储 diff，节省 95% 空间
3. ✅ 成熟稳定：经过 20 年验证的版本控制系统
4. ✅ 分支管理：天然支持"平行世界"创作

功能：
1. 自动 Git 提交：每次 /webnovel-write 完成后自动 commit
2. 回滚：检查未备份改动后，在当前分支提交完整的备份版本
3. 版本历史：git log 查看完整历史
4. 差异对比：git diff 查看任意两个版本的差异
5. 分支创建：git branch 从任意时间点创建分支

使用方式：
  # 在第 45 章完成后自动备份（自动 git commit）
  python backup_manager.py --chapter 45

  # 回滚到第 30 章状态（优先使用 Git，其次使用本地快照）
  python backup_manager.py --rollback 30

  # 查看第 20 章和第 40 章的差异（git diff）
  python backup_manager.py --diff 20 40

  # 从第 50 章创建分支（git branch）
  python backup_manager.py --create-branch 50 --branch-name "alternative-ending"

  # 列出 Git 恢复点和本地快照
  python backup_manager.py --list

Git 提交规范：
  - 提交信息格式: "Chapter {N}: {章节标题}"
  - Tag 格式: "ch{N}" (如 ch0045)
  - 每个章节对应一个 tag，无内容变更时可复用已有 commit

数据一致性保证：
  ✅ 回滚时，state.json 和所有 .md 文件同步回滚
  ✅ 不会出现"状态记录筑基期，但文件里写着金丹期"的数据撕裂
"""

import subprocess
import json
import os
import re
import sys
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory, mkdtemp

from runtime_compat import enable_windows_utf8_stdio
from datetime import datetime
from typing import Optional, List, Tuple

# ============================================================================
# 安全修复：导入安全工具函数（P1 MEDIUM）
# ============================================================================
from security_utils import sanitize_commit_message, is_git_available, is_git_repo, git_graceful_operation
from project_locator import normalize_windows_path, resolve_project_root

# Windows 编码兼容性修复
if sys.platform == "win32":
    enable_windows_utf8_stdio()

# Scope Windows long-path support to the backup manager's Git processes.
_GIT_COMMAND = ("git", "-c", "core.longpaths=true") if os.name == "nt" else ("git",)
_LOCAL_DIRECTORIES = ("正文", "小说_故事", "chapters", "大纲", "设定集")
_LOCAL_STATE = Path(".webnovel", "state.json")
_LOCAL_SNAPSHOT = re.compile(r"snapshot_ch(-?\d+)_(\d{8}_\d{6}_\d{6})")


class BackupError(RuntimeError):
    """Backup or restore operation failed."""


def _local_backup_dir(project_root: Path) -> Path:
    directory = project_root.resolve() / ".webnovel" / "backups"
    if directory.resolve() != directory:
        raise BackupError("本地快照目录包含链接，拒绝访问")
    return directory


def _local_snapshots(project_root: Path) -> List[Tuple[str, int, Path]]:
    snapshots = []
    for candidate in _local_backup_dir(project_root).glob("snapshot_ch*"):
        match = _LOCAL_SNAPSHOT.fullmatch(candidate.name)
        if match and candidate.is_dir() and not candidate.is_symlink() and candidate.resolve() == candidate:
            snapshots.append((match[2], int(match[1]), candidate))
    return sorted(snapshots, reverse=True)


class GitBackupManager:
    """基于 Git 的备份管理器（支持优雅降级）"""

    def __init__(self, project_root: str, *, initialize: bool = True):
        self.project_root = Path(project_root)
        self.git_dir = self.project_root / ".git"
        self.git_available = is_git_available()

        if not self.git_available:
            print("⚠️  Git 不可用，将使用本地备份模式")
            print("💡 如需启用 Git 版本控制，请安装 Git: https://git-scm.com/")
            return

        # 检查 Git 是否初始化
        if initialize and not self.git_dir.exists():
            print("⚠️  Git 未初始化，请先运行 /webnovel-init 或手动执行 git init")
            print("💡 现在自动初始化 Git...")
            self._init_git()

    def _init_git(self) -> bool:
        """初始化 Git 仓库"""
        try:
            # git init
            subprocess.run(
                [*_GIT_COMMAND, "init"],
                cwd=self.project_root,
                check=True,
                capture_output=True
            )

            # 创建 .gitignore
            gitignore_file = self.project_root / ".gitignore"
            if not gitignore_file.exists():
                with open(gitignore_file, 'w', encoding='utf-8') as f:
                    f.write("""# Python
__pycache__/
*.py[cod]
*.so

# Temporary files
*.tmp
*.bak
.DS_Store

# IDE
.vscode/
.idea/

# Don't ignore .webnovel (we need to track state.json)
# But ignore cache files
.webnovel/context_cache.json

# Env files
.env
.env.*
!.env.example
""")

            # 初始提交
            subprocess.run(
                [*_GIT_COMMAND, "add", "."],
                cwd=self.project_root,
                check=True,
                capture_output=True
            )

            subprocess.run(
                [*_GIT_COMMAND, "commit", "-m", "Initial commit: Project initialized"],
                cwd=self.project_root,
                check=True,
                capture_output=True
            )

            print("✅ Git 仓库已初始化")
            return True

        except subprocess.CalledProcessError as e:
            print(f"❌ Git 初始化失败: {e}")
            return False

    def _run_git_command(self, args: List[str], check: bool = True) -> Tuple[bool, str, str]:
        """执行 Git 命令（支持优雅降级）"""
        if not self.git_available:
            return False, "", "Git 不可用"

        try:
            result = subprocess.run(
                [*_GIT_COMMAND, *args],
                cwd=self.project_root,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=60
            )
            ok = result.returncode == 0
            if check and not ok:
                message = (result.stderr or result.stdout).strip()
                raise BackupError(f"git {' '.join(args)} 失败: {message}")
            return ok, result.stdout, result.stderr
        except subprocess.TimeoutExpired:
            if check:
                raise BackupError(f"git {' '.join(args)} 失败: Git 命令超时")
            return False, "", "Git 命令超时"
        except OSError as e:
            if check:
                raise BackupError(f"git {' '.join(args)} 失败: {e}")
            return False, "", str(e)

    @staticmethod
    def _format_git_output(stdout: str, stderr: str) -> str:
        """合并 Git 输出，优先保留 stderr 中的故障信息。"""
        return "\n".join(part.strip() for part in (stderr, stdout) if part.strip())

    def _local_backup(self, chapter_num: int) -> bool:
        """本地备份（Git 不可用时的降级方案）"""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        backup_name = f"snapshot_ch{chapter_num:04d}_{timestamp}"

        try:
            backup_dir = _local_backup_dir(self.project_root)
            backup_path = backup_dir / backup_name
            backup_dir.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(prefix=".pending-", dir=backup_dir) as staging:
                snapshot = Path(staging) / "snapshot"
                snapshot.mkdir()
                copied = []
                for folder_name in _LOCAL_DIRECTORIES:
                    source_dir = self.project_root / folder_name
                    if source_dir.is_dir():
                        shutil.copytree(source_dir, snapshot / folder_name)
                        copied.append(folder_name)

                state_file = self.project_root / _LOCAL_STATE
                if state_file.is_file():
                    target_state_dir = snapshot / ".webnovel"
                    target_state_dir.mkdir()
                    shutil.copy2(state_file, target_state_dir / "state.json")
                    copied.append(".webnovel/state.json")
                if not copied:
                    print("❌ 未找到正文、大纲、设定集或 state.json 可备份")
                    return False
                snapshot.rename(backup_path)
        except (OSError, RuntimeError) as e:
            print(f"❌ 本地备份失败: {e}")
            return False

        try:
            previous = [path for _, _, path in _local_snapshots(self.project_root) if path != backup_path]
            for old_snapshot in previous[9:]:
                shutil.rmtree(old_snapshot)
        except (OSError, RuntimeError) as e:
            print(f"⚠️ 已保存新快照，旧快照清理失败: {e}")
        print(f"✅ 本地备份完成: {backup_path}")
        print(f"📦 已备份: {', '.join(copied)}")
        return True

    @staticmethod
    def _reject_snapshot_links(directory, names):
        for name in names:
            entry = Path(directory) / name
            if entry.is_symlink() or entry.resolve() != entry:
                raise BackupError(f"快照包含链接，拒绝恢复：{entry}")
        return []

    def _stage_snapshot(self, project: Path, snapshot: Path, staging: Path) -> List[Path]:
        resources = []
        for relative in (*map(Path, _LOCAL_DIRECTORIES), _LOCAL_STATE):
            source = snapshot / relative
            if not source.exists() and not source.is_symlink():
                continue
            target = project / relative
            if source.resolve() != source or target.resolve() != target:
                raise BackupError(f"恢复路径包含链接：{relative}")
            if relative == _LOCAL_STATE and source.is_file():
                (staging / relative.parent).mkdir()
                shutil.copy2(source, staging / relative)
            elif relative != _LOCAL_STATE and source.is_dir():
                shutil.copytree(source, staging / relative, ignore=self._reject_snapshot_links)
            else:
                raise BackupError(f"快照内容类型异常：{relative}")
            resources.append(relative)
        if not resources:
            raise BackupError("快照没有可恢复的正文、设定或状态")
        return resources

    def _restore_local_snapshot(self, snapshot: Path) -> bool:
        project = self.project_root.resolve()
        preserved = None
        moved = []
        installed = []
        try:
            with TemporaryDirectory(prefix=".restore-", dir=snapshot.parent) as temporary:
                staging = Path(temporary)
                resources = self._stage_snapshot(project, snapshot, staging)
                preserved = Path(mkdtemp(prefix="restore-before-", dir=snapshot.parent))
                try:
                    for relative in resources:
                        target = project / relative
                        if target.exists():
                            original = preserved / relative
                            original.parent.mkdir(parents=True, exist_ok=True)
                            target.rename(original)
                            moved.append((original, target))
                        if os.path.lexists(target):
                            raise BackupError(f"文件已出现新的改动，停止恢复：{relative}")
                        (staging / relative).rename(target)
                        installed.append((target, staging / relative))
                except (OSError, RuntimeError):
                    # Attempt each reversal even if another file is locked.
                    for source, target in (*reversed(installed), *reversed(moved)):
                        try:
                            if os.path.lexists(target):
                                raise BackupError("目标已存在，请手动确认")
                            source.rename(target)
                        except (OSError, RuntimeError) as error:
                            print(f"⚠️ 无法撤回 {source}: {error}")
                    raise
        except (OSError, RuntimeError) as e:
            print(f"❌ 本地快照恢复失败: {e}")
            if preserved is not None:
                print(f"⚠️ 请检查恢复前的文件目录: {preserved}")
            return False

        print(f"✅ 已恢复本地快照: {snapshot.name}")
        print(f"📦 恢复前的文件保存在: {preserved}")
        return True

    def _rollback_local(self, chapter_num: int) -> bool:
        try:
            snapshot = next((path for _, chapter, path in _local_snapshots(self.project_root) if chapter == chapter_num), None)
        except (OSError, RuntimeError) as e:
            print(f"❌ 无法读取本地快照: {e}")
            return False
        if snapshot is None:
            print(f"❌ 第 {chapter_num} 章没有可用的本地快照")
            return False
        return self._restore_local_snapshot(snapshot)

    def backup(self, chapter_num: int, chapter_title: str = "") -> bool:
        """
        备份当前状态（Git commit + tag，或本地备份）

        Args:
            chapter_num: 章节号
            chapter_title: 章节标题（可选）
        """
        print(f"📝 正在备份第 {chapter_num} 章...")

        # 如果 Git 不可用，使用本地备份
        if not self.git_available:
            return self._local_backup(chapter_num)

        # Step 1: git add .
        success, stdout, stderr = self._run_git_command(["add", "."], check=False)
        if not success:
            print(f"❌ 备份失败：git add 失败: {self._format_git_output(stdout, stderr)}")
            return False

        # Step 2: git commit
        commit_message = f"Chapter {chapter_num}"
        if chapter_title:
            # ============================================================================
            # 安全修复：清理提交消息，防止命令注入 (CWE-77) - P1 MEDIUM
            # 原代码: commit_message += f": {chapter_title}"
            # 漏洞: chapter_title可能包含 Git 标志（如 --author, --amend）导致命令注入
            # ============================================================================
            safe_chapter_title = sanitize_commit_message(chapter_title)
            commit_message += f": {safe_chapter_title}"

        success, staged_files, stderr = self._run_git_command(
            ["diff", "--cached", "--name-only"], check=False
        )
        if not success:
            print(f"❌ 备份失败：无法检查待提交文件: {self._format_git_output(staged_files, stderr)}")
            return False

        if staged_files:
            success, stdout, stderr = self._run_git_command(["commit", "-m", commit_message], check=False)
            if not success:
                print(f"❌ 备份失败：git commit 失败: {self._format_git_output(stdout, stderr)}")
                return False
            print(f"✅ Git 提交完成: {commit_message}")
        else:
            print("本章无内容变更，使用当前提交创建恢复点")

        # Step 3: git tag
        tag_name = f"ch{chapter_num:04d}"
        # Replace the tag in one Git operation so a failed update keeps the old recovery point.
        success, stdout, stderr = self._run_git_command(
            ["tag", "--force", tag_name, "HEAD"], check=False
        )
        if not success:
            print(f"❌ 备份失败：无法保存恢复点 {tag_name}: {self._format_git_output(stdout, stderr)}")
            return False

        print(f"✅ Git 恢复点已保存: {tag_name}")
        return True

    def rollback(self, chapter_num: int) -> bool:
        """
        前滚式恢复到指定章节（在当前分支创建恢复提交）
        """

        if not self.git_available or not self.git_dir.exists():
            return self._rollback_local(chapter_num)
        tag_name = f"ch{chapter_num:04d}"

        success, target, _ = self._run_git_command(
            ["rev-parse", "--verify", f"refs/tags/{tag_name}^{{commit}}"], check=False
        )
        if not success:
            print(f"备份点 {tag_name} 不存在，查找同章的本地快照")
            return self._rollback_local(chapter_num)
        target = target.strip()
        print(f"🔄 正在回滚到第 {chapter_num} 章...")
        print("💾 将在当前分支创建一个恢复提交，历史不会丢失")

        success, branch, branch_error = self._run_git_command(["symbolic-ref", "--short", "HEAD"], check=False)
        if not success or not branch.strip():
            print(f"❌ 当前不在分支上，无法创建前滚恢复提交: {self._format_git_output(branch, branch_error)}")
            return False

        success, head, stderr = self._run_git_command(["rev-parse", "--verify", "HEAD"], check=False)
        if not success:
            print(f"❌ 无法读取当前提交: {self._format_git_output(head, stderr)}")
            return False
        head = head.strip()

        success, status, stderr = self._run_git_command(
            ["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"], check=False
        )
        if not success:
            print(f"❌ 无法检查未备份改动: {self._format_git_output(status, stderr)}")
            return False
        if status:
            print("❌ 项目有未备份的改动。请先备份或另存这些改动，再执行回滚。")
            return False

        success, changed_files, stderr = self._run_git_command(
            ["diff", "--no-renames", "--name-only", "-z", head, target, "--"], check=False
        )
        if not success:
            print(f"❌ 无法比较备份点: {self._format_git_output(changed_files, stderr)}")
            return False
        if not changed_files:
            print(f"✅ 当前文件已与第 {chapter_num} 章备份一致")
            return True

        success, ignored_files, stderr = self._run_git_command(
            ["ls-files", "--others", "--ignored", "--exclude-standard", "-z"], check=False
        )
        if not success:
            print(f"❌ 无法检查 Git 忽略的本地文件: {stderr.strip()}")
            return False
        # Git can silently replace ignored files. Check exact and file/directory
        # conflicts without blocking unrelated ignored files such as caches.
        changed_paths = {Path(name) for name in changed_files.split("\0") if name}
        changed_parents = {parent for item in changed_paths for parent in item.parents}
        for name in filter(None, ignored_files.split("\0")):
            item = Path(name)
            if item in changed_paths or item in changed_parents or any(parent in changed_paths for parent in item.parents):
                print(f"❌ 回滚会覆盖 Git 忽略的本地文件: {name}。请先另存该文件。")
                return False

        # A two-tree update also removes tracked files absent from the backup.
        success, stdout, stderr = self._run_git_command(["read-tree", "-m", "-u", head, target], check=False)
        if not success:
            print(f"❌ 回滚失败: {self._format_git_output(stdout, stderr)}")
            return False

        success, stdout, stderr = self._run_git_command(
            ["commit", "-m", f"rollback: 恢复到 {tag_name} 备份点"],
            check=False,
        )
        if not success:
            print(f"❌ 回滚提交失败: {self._format_git_output(stdout, stderr)}")
            same_head, current_head, _ = self._run_git_command(["rev-parse", "--verify", "HEAD"], check=False)
            if same_head and current_head.strip() == head:
                restored, output, error = self._run_git_command(
                    ["read-tree", "-m", "-u", target, head], check=False
                )
                if restored:
                    print("已撤回本次回滚写入")
                    return False
                print(self._format_git_output(output, error))
            print("⚠️ 无法自动撤回回滚写入。请检查项目当前状态后再试。")
            return False

        print(f"✅ 已在 {branch.strip()} 分支恢复到第 {chapter_num} 章！")
        print(f"\n💡 提示:")
        print(f"  - 所有文件（state.json + 正文/*.md）已同步恢复")
        print(f"  - 历史提交保留，可用 git log 查看恢复记录")

        return True

    def diff(self, chapter_a: int, chapter_b: int):
        """对比两个版本的差异（Git diff）"""

        tag_a = f"ch{chapter_a:04d}"
        tag_b = f"ch{chapter_b:04d}"

        print(f"📊 对比第 {chapter_a} 章 与 第 {chapter_b} 章的差异...\n")

        success, output, error = self._run_git_command(["diff", tag_a, tag_b, "--stat"], check=False)

        if not success:
            print(f"❌ 对比失败: {self._format_git_output(output, error)}")
            return

        print("📈 文件变更统计：")
        print(output)

        # 显示 state.json 的详细差异
        print("\n📝 state.json 详细差异：")
        success, state_diff, _ = self._run_git_command(
            ["diff", tag_a, tag_b, "--", ".webnovel/state.json"],
            check=False,
        )

        if success and state_diff:
            print(state_diff[:2000])  # 限制输出长度
            if len(state_diff) > 2000:
                print("\n...(输出过长，已截断)")
        else:
            print("(无变更)")

    def list_backups(self):
        """列出 Git 恢复点及已有的本地快照。"""
        try:
            snapshots = _local_snapshots(self.project_root)
        except (OSError, RuntimeError) as e:
            print(f"❌ 无法读取本地快照: {e}")
            snapshots = []
        if snapshots:
            print("📚 本地快照：")
            for _, chapter, snapshot in snapshots:
                print(f"📖 第 {chapter} 章 | {snapshot.name}")
        if not self.git_available or not self.git_dir.exists():
            if not snapshots:
                print("⚠️  暂无备份")
            return

        # 获取所有 tags
        success, tags_output, _ = self._run_git_command(["tag", "-l", "ch*"], check=False)

        if not success or not tags_output:
            if not snapshots:
                print("⚠️  暂无备份")
            return

        print("\n📚 备份列表（Git tags）：\n")
        tags = sorted(tags_output.strip().split('\n'))

        for tag in tags:
            # 提取章节号
            chapter_num = int(tag[2:])

            # 获取该 tag 的提交信息
            success, commit_info, _ = self._run_git_command(
                ["log", tag, "-1", "--format=%h %ci %s"],
                check=False,
            )

            if success:
                print(f"📖 {tag} | {commit_info.strip()}")

        print(f"\n总计：{len(tags)} 个备份")

        # 显示最近 5 次提交
        print("\n📜 最近提交历史：\n")
        success, log_output, _ = self._run_git_command(
            ["log", "--oneline", "-5"],
            check=False,
        )

        if success:
            print(log_output)

    def create_branch(self, chapter_num: int, branch_name: str) -> bool:
        """从指定章节创建分支（Git branch）"""

        tag_name = f"ch{chapter_num:04d}"

        print(f"🌿 从第 {chapter_num} 章创建分支: {branch_name}")

        # 检查 tag 是否存在
        success, _, _ = self._run_git_command(["rev-parse", tag_name], check=False)

        if not success:
            print(f"❌ Tag '{tag_name}' 不存在")
            return False

        # 创建分支
        success, output, error = self._run_git_command(["branch", branch_name, tag_name], check=False)

        if not success:
            print(f"❌ 创建分支失败: {self._format_git_output(output, error)}")
            return False

        print(f"✅ 分支已创建: {branch_name}")
        print(f"\n💡 切换到分支:")
        print(f"  git checkout {branch_name}")

        return True

def main():
    import argparse

    parser = argparse.ArgumentParser(
        description="Git 集成备份管理系统",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例：
  # 在第 45 章完成后自动备份
  python backup_manager.py --chapter 45

  # 回滚到第 30 章（原子性：state.json + 所有 .md 文件）
  python backup_manager.py --rollback 30

  # 查看第 20 章和第 40 章的差异
  python backup_manager.py --diff 20 40

  # 从第 50 章创建分支
  python backup_manager.py --create-branch 50 --branch-name "alternative-ending"

  # 列出所有备份
  python backup_manager.py --list
        """
    )

    parser.add_argument('--chapter', type=int, help='备份章节号')
    parser.add_argument('--chapter-title', help='章节标题（可选）')
    parser.add_argument('--rollback', type=int, metavar='CHAPTER', help='回滚到指定章节的 Git 恢复点或最近本地快照')
    parser.add_argument('--diff', nargs=2, type=int, metavar=('A', 'B'), help='对比两个版本')
    parser.add_argument('--create-branch', type=int, metavar='CHAPTER', help='从指定章节创建分支')
    parser.add_argument('--branch-name', help='分支名称')
    parser.add_argument('--list', action='store_true', help='列出所有备份')
    parser.add_argument('--project-root', default='.', help='项目根目录')

    args = parser.parse_args()

    # 解析项目根目录（允许传入“工作区根目录”，统一解析到真正的 book project_root）
    try:
        explicit_root = normalize_windows_path(args.project_root).expanduser().resolve()
        if (args.list or args.rollback is not None) and _local_snapshots(explicit_root):
            # A missing state file may be the reason the user is restoring.
            project_root = explicit_root
        else:
            project_root = resolve_project_root(args.project_root)
    except (OSError, RuntimeError) as exc:
        print(f"❌ 无法定位项目或快照目录: {exc}", file=sys.stderr)
        sys.exit(1)

    # 创建管理器
    manager = GitBackupManager(str(project_root), initialize=args.chapter is not None)

    # 执行操作
    if args.chapter is not None:
        if not manager.backup(args.chapter, args.chapter_title or ""):
            sys.exit(1)

    elif args.rollback is not None:
        if not manager.rollback(args.rollback):
            sys.exit(1)

    elif args.diff:
        manager.diff(args.diff[0], args.diff[1])

    elif args.create_branch:
        if not args.branch_name:
            print("❌ 创建分支需要 --branch-name 参数")
            sys.exit(1)
        manager.create_branch(args.create_branch, args.branch_name)

    elif args.list:
        manager.list_backups()

    else:
        parser.print_help()

if __name__ == "__main__":
    main()
