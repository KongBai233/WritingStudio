// Built-in Web directory & file browser modal (works across Windows, Linux, WSL, and embedded browsers).

export function formatEntrySize(bytes = 0) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function createPathPickerController({
  $,
  api,
  doc = globalThis.document
} = {}) {
  let state = {
    open: false,
    kind: 'directory',
    currentPath: '',
    parentPath: '',
    selectedPath: '',
    showHidden: false,
    roots: [],
    entries: [],
    resolve: null
  };

  function dialog() {
    return $('pathPickerDialog');
  }

  function setMessage(text = '', level = '') {
    const el = $('pathPickerMessage');
    if (!el) return;
    el.textContent = text;
    el.className = level ? `pathPickerMessage is-${level}` : 'pathPickerMessage';
    el.hidden = !text;
  }

  function effectiveSelection() {
    if (state.kind === 'file') return state.selectedPath || '';
    return state.selectedPath || state.currentPath || '';
  }

  function updateFooter() {
    const chosen = effectiveSelection();
    const preview = $('pathPickerSelection');
    if (preview) {
      preview.textContent = chosen
        ? `将选择：${chosen}`
        : (state.kind === 'file' ? '请选择一个文件' : '请浏览并选择一个文件夹');
    }
    const confirmBtn = $('pathPickerConfirm');
    if (confirmBtn) {
      confirmBtn.disabled = !chosen;
      if (state.kind === 'file') {
        confirmBtn.textContent = '选择该文件';
      } else {
        confirmBtn.textContent = state.selectedPath ? '选择所选文件夹' : '选择当前目录';
      }
    }
    const upBtn = $('pathPickerUp');
    if (upBtn) upBtn.disabled = !state.parentPath;
  }

  function renderRoots() {
    const mount = $('pathPickerRoots');
    if (!mount || !doc) return;
    mount.textContent = '';
    for (const root of state.roots) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'pathPickerRootBtn';
      if (root.path && state.currentPath && root.path.toLowerCase() === state.currentPath.toLowerCase()) {
        btn.classList.add('active');
      }
      btn.textContent = root.label;
      btn.title = root.path;
      btn.onclick = () => loadDirectory(root.path);
      mount.appendChild(btn);
    }
  }

  function renderEntries() {
    const list = $('pathPickerList');
    if (!list || !doc) return;
    list.textContent = '';

    if (!state.entries.length) {
      const empty = doc.createElement('div');
      empty.className = 'pathPickerEmpty';
      empty.textContent = state.kind === 'file'
        ? '此目录为空（可返回上级或切换其他盘符）'
        : '此目录下暂无子文件夹（可直接点击“选择当前目录”或新建文件夹）';
      list.appendChild(empty);
      return;
    }

    for (const entry of state.entries) {
      const row = doc.createElement('div');
      row.className = `pathPickerRow is-${entry.kind}`;
      row.setAttribute('role', 'option');
      const isSelected = Boolean(state.selectedPath && state.selectedPath === entry.path);
      row.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected) row.classList.add('selected');

      const mainBtn = doc.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'pathPickerRowMain';
      mainBtn.title = entry.path;

      const icon = doc.createElement('span');
      icon.className = 'pathPickerRowIcon';
      icon.textContent = entry.kind === 'directory' ? '📁' : '📄';

      const name = doc.createElement('span');
      name.className = 'pathPickerRowName';
      name.textContent = entry.name;

      const meta = doc.createElement('span');
      meta.className = 'pathPickerRowMeta';
      meta.textContent = entry.kind === 'file' ? formatEntrySize(entry.size) : '';

      mainBtn.appendChild(icon);
      mainBtn.appendChild(name);
      mainBtn.appendChild(meta);

      mainBtn.onclick = () => {
        if (entry.kind === 'directory' && state.kind === 'file') {
          loadDirectory(entry.path);
          return;
        }
        state.selectedPath = state.selectedPath === entry.path ? '' : entry.path;
        renderEntries();
        updateFooter();
      };
      mainBtn.ondblclick = () => {
        if (entry.kind === 'directory') {
          loadDirectory(entry.path);
        } else if (state.kind === 'file') {
          closeWith(entry.path);
        }
      };

      row.appendChild(mainBtn);

      if (entry.kind === 'directory') {
        const openBtn = doc.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'ghost small pathPickerEnterBtn';
        openBtn.textContent = '进入';
        openBtn.onclick = (event) => {
          event.stopPropagation();
          loadDirectory(entry.path);
        };
        row.appendChild(openBtn);
      }

      list.appendChild(row);
    }
  }

  async function loadDirectory(targetPath = '') {
    setMessage('正在读取目录...', 'info');
    try {
      const data = await api('/api/fs/list', {
        method: 'POST',
        body: JSON.stringify({
          path: targetPath,
          kind: state.kind,
          showHidden: state.showHidden
        })
      });
      state.currentPath = data.currentPath || '';
      state.parentPath = data.parentPath || '';
      state.roots = Array.isArray(data.roots) ? data.roots : [];
      state.entries = Array.isArray(data.entries) ? data.entries : [];
      state.selectedPath = state.kind === 'file' ? (data.selectedFile || '') : '';
      if ($('pathPickerAddress')) $('pathPickerAddress').value = state.currentPath;

      const notices = [];
      if (data.notice) notices.push(data.notice);
      if (data.truncated) notices.push(`目录项目较多，当前仅显示前 ${state.entries.length} / ${data.totalCount} 项`);
      setMessage(notices.join('；'), notices.length ? 'warn' : '');

      renderRoots();
      renderEntries();
      updateFooter();
    } catch (error) {
      setMessage(error?.message || '读取目录失败', 'error');
      updateFooter();
    }
  }

  async function createNewFolder() {
    const input = $('pathPickerNewFolderInput');
    const name = String(input?.value || '').trim();
    if (!name) {
      setMessage('请输入新文件夹名称', 'warn');
      input?.focus();
      return;
    }
    try {
      const created = await api('/api/fs/mkdir', {
        method: 'POST',
        body: JSON.stringify({ parentPath: state.currentPath, name })
      });
      if (input) input.value = '';
      if ($('pathPickerNewFolderRow')) $('pathPickerNewFolderRow').hidden = true;
      await loadDirectory(created.path);
      setMessage(`已创建并进入文件夹：${created.name}`, 'ok');
    } catch (error) {
      setMessage(error?.message || '新建文件夹失败', 'error');
    }
  }

  async function tryNativeFallback() {
    const btn = $('pathPickerNativeBtn');
    const oldDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    setMessage('正在尝试唤起系统原生选择器...', 'info');
    try {
      const { path } = await api('/api/pick-path', {
        method: 'POST',
        body: JSON.stringify({ kind: state.kind })
      });
      if (path) {
        closeWith(path);
      } else {
        setMessage('系统选择器已取消（你也可以直接在上方列表中选择）', 'warn');
      }
    } catch (error) {
      setMessage(`系统原生选择器不可用：${error?.message || String(error)}`, 'error');
    } finally {
      if (btn) btn.disabled = oldDisabled;
    }
  }

  function closeWith(value = '') {
    const dlg = dialog();
    state.open = false;
    if ($('pathPickerNewFolderRow')) $('pathPickerNewFolderRow').hidden = true;
    if (dlg && dlg.open && typeof dlg.close === 'function') dlg.close();
    const resolve = state.resolve;
    state.resolve = null;
    if (resolve) resolve(value);
  }

  function bindControls() {
    const dlg = dialog();
    if (!dlg || dlg.dataset.bound === 'true') return;
    dlg.dataset.bound = 'true';

    if ($('pathPickerClose')) $('pathPickerClose').onclick = () => closeWith('');
    if ($('pathPickerCancel')) $('pathPickerCancel').onclick = () => closeWith('');
    if ($('pathPickerConfirm')) {
      $('pathPickerConfirm').onclick = () => {
        const chosen = effectiveSelection();
        if (chosen) closeWith(chosen);
      };
    }
    if ($('pathPickerUp')) {
      $('pathPickerUp').onclick = () => {
        if (state.parentPath) loadDirectory(state.parentPath);
      };
    }
    if ($('pathPickerRefresh')) {
      $('pathPickerRefresh').onclick = () => loadDirectory(state.currentPath);
    }
    if ($('pathPickerGo')) {
      $('pathPickerGo').onclick = () => loadDirectory($('pathPickerAddress')?.value || '');
    }
    if ($('pathPickerAddress')) {
      $('pathPickerAddress').onkeydown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          loadDirectory($('pathPickerAddress').value || '');
        }
      };
    }
    if ($('pathPickerShowHidden')) {
      $('pathPickerShowHidden').onchange = () => {
        state.showHidden = Boolean($('pathPickerShowHidden').checked);
        loadDirectory(state.currentPath);
      };
    }
    if ($('pathPickerNewFolderToggle')) {
      $('pathPickerNewFolderToggle').onclick = () => {
        const row = $('pathPickerNewFolderRow');
        if (!row) return;
        row.hidden = !row.hidden;
        if (!row.hidden) $('pathPickerNewFolderInput')?.focus();
      };
    }
    if ($('pathPickerNewFolderCreate')) {
      $('pathPickerNewFolderCreate').onclick = () => createNewFolder();
    }
    if ($('pathPickerNewFolderInput')) {
      $('pathPickerNewFolderInput').onkeydown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          createNewFolder();
        }
      };
    }
    if ($('pathPickerNativeBtn')) {
      $('pathPickerNativeBtn').onclick = () => tryNativeFallback();
    }
    dlg.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeWith('');
    });
    dlg.addEventListener('click', (event) => {
      if (event.target === dlg) closeWith('');
    });
  }

  function openPathPicker({ kind = 'directory', initialPath = '', title = '' } = {}) {
    const dlg = dialog();
    if (!dlg || typeof dlg.showModal !== 'function') return null;
    bindControls();
    if (state.resolve) closeWith('');

    state.open = true;
    state.kind = kind === 'file' ? 'file' : 'directory';
    state.selectedPath = '';
    state.showHidden = Boolean($('pathPickerShowHidden')?.checked);

    if ($('pathPickerTitle')) {
      $('pathPickerTitle').textContent = title || (state.kind === 'file' ? '选择本地文件' : '选择本地文件夹');
    }
    if ($('pathPickerSubtitle')) {
      $('pathPickerSubtitle').textContent = state.kind === 'file'
        ? '单击文件夹进入，单击选中文件或双击直接确认'
        : '双击文件夹进入内部，或直接点击底部按钮选择当前目录';
    }
    if ($('pathPickerNewFolderToggle')) {
      $('pathPickerNewFolderToggle').hidden = state.kind === 'file';
    }
    if ($('pathPickerNewFolderRow')) $('pathPickerNewFolderRow').hidden = true;

    return new Promise(resolve => {
      state.resolve = resolve;
      dlg.showModal();
      loadDirectory(initialPath);
    });
  }

  return {
    bindControls,
    openPathPicker
  };
}
