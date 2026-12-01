#!/usr/bin/env python3
# -*- coding: utf-8 -*-

import sys
from pathlib import Path

import pytest


def _ensure_scripts_on_path() -> None:
    scripts_dir = Path(__file__).resolve().parents[2]
    if str(scripts_dir) not in sys.path:
        sys.path.insert(0, str(scripts_dir))


def test_atomic_write_json_fails_fast_when_temp_file_creation_is_denied(tmp_path, monkeypatch):
    _ensure_scripts_on_path()

    import security_utils

    target = tmp_path / "registry" / "workspaces.json"
    target.parent.mkdir()
    attempts = 0

    class UnexpectedRetry(RuntimeError):
        pass

    def deny_create(*args, **kwargs):
        nonlocal attempts
        attempts += 1
        if attempts > 1:
            raise UnexpectedRetry("temporary file creation retried after permission denial")
        raise PermissionError(13, "permission denied", str(target.parent))

    monkeypatch.setattr(security_utils.os, "open", deny_create)

    with pytest.raises(security_utils.AtomicWriteError, match="permission denied"):
        security_utils.atomic_write_json(target, {"workspaces": {}}, use_lock=False, backup=False)

    assert attempts == 1
