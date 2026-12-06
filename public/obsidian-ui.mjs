// Frontend Obsidian Vault settings, sync status badge, and sync history controller.

export const OBSIDIAN_BADGE_KEY = 'writingStudio.obsidianSyncBadge';
export const OBSIDIAN_HISTORY_KEY = 'writingStudio.obsidianSyncHistory';
export const OBSIDIAN_HISTORY_LIMIT = 50;

export function normalizeObsidianLevel(level = 'ok') {
  return level === 'warn' || level === 'error' ? level : 'ok';
}

export function describeObsidianStatus(obsidian = {}) {
  if (!obsidian.configured) return { text: '尚未配置 Obsidian Vault 路径', level: 'warn' };
  const sourceLabel = obsidian.source === 'env' ? '（来自环境变量）' : '';
  if (!obsidian.obsidianSyncEnabled) return { text: `已关闭自动同步${sourceLabel}：${obsidian.vault}`, level: 'warn' };
  if (!obsidian.exists) return { text: `目录不存在，可点击“初始化 Vault”创建：${obsidian.vault}`, level: 'warn' };
  if (!obsidian.writable) return { text: `目录不可写，请检查权限：${obsidian.vault}`, level: 'error' };
  if (!obsidian.isVault) return { text: `目录可写，但尚未包含 .obsidian 配置夹（可点击“初始化 Vault”）：${obsidian.vault}`, level: 'warn' };
  return { text: `Vault 就绪${sourceLabel}：${obsidian.syncDir}`, level: 'ok' };
}

export function createObsidianUiController({
  $,
  api,
  setStatus,
  applyConfig,
  requestNativePathPick,
  setPathInputValue,
  currentNovelProjectOperation,
  storage = globalThis.localStorage,
  doc = globalThis.document
} = {}) {
  function setObsidianConfigStatus(message = '', level = '') {
    const el = $('obsidianConfigStatus');
    if (!el) return;
    el.textContent = message;
    el.className = level ? `statusText ${level}` : 'statusText';
  }

  function renderObsidianSettingsStatus(obsidian = null) {
    const badge = $('obsidianSettingsBadge');
    if (!badge) return;
    badge.classList.remove('is-ok', 'is-warn', 'is-error');
    if (!obsidian) {
      badge.textContent = '未检测';
      return;
    }
    if (!obsidian.configured) {
      badge.textContent = '未配置';
      badge.classList.add('is-warn');
      return;
    }
    if (!obsidian.obsidianSyncEnabled) {
      badge.textContent = '已关闭';
      badge.classList.add('is-warn');
      return;
    }
    if (!obsidian.exists) {
      badge.textContent = '目录不存在';
      badge.classList.add('is-warn');
      return;
    }
    if (!obsidian.writable) {
      badge.textContent = '目录不可写';
      badge.classList.add('is-error');
      return;
    }
    badge.textContent = obsidian.isVault ? '已启用 · Vault 可写' : '已启用 · 目录可写';
    badge.classList.add('is-ok');
  }

  async function loadObsidianSettingsStatus({ probeForm = false, showMessage = false } = {}) {
    const data = probeForm
      ? await api('/api/obsidian/status', {
          method: 'POST',
          body: JSON.stringify({
            obsidianVault: $('obsidianVault')?.value || '',
            obsidianSyncEnabled: $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true
          })
        })
      : await api('/api/obsidian/status');
    const obsidian = data?.obsidian || null;
    renderObsidianSettingsStatus(obsidian);
    if (showMessage && obsidian) {
      const summary = describeObsidianStatus(obsidian);
      setObsidianConfigStatus(summary.text, summary.level);
    }
    return obsidian;
  }

  async function pickObsidianVault() {
    try {
      const selected = await requestNativePathPick('directory', {
        initialPath: $('obsidianVault')?.value || '',
        title: '选择 Obsidian Vault 文件夹'
      });
      if (!selected) return;
      setPathInputValue('obsidianVault', selected);
      await loadObsidianSettingsStatus({ probeForm: true, showMessage: true });
    } catch (e) {
      if (/AbortError/i.test(e.name || e.message || '')) return;
      setObsidianConfigStatus(`选择文件夹失败：${e.message || String(e)}`, 'error');
    }
  }

  async function saveObsidianConfig() {
    const btn = $('saveObsidianConfig');
    const oldDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    try {
      const obsidianVault = String($('obsidianVault')?.value || '').trim();
      const obsidianSyncEnabled = $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true;
      const { config, obsidian } = await api('/api/config', {
        method: 'POST',
        body: JSON.stringify({ action: 'updateObsidian', obsidianVault, obsidianSyncEnabled })
      });
      if (config) applyConfig(config);
      renderObsidianSettingsStatus(obsidian);
      const summary = describeObsidianStatus(obsidian || {});
      setObsidianConfigStatus(`已保存同步配置 · ${summary.text}`, summary.level === 'error' ? 'error' : 'ok');
    } catch (e) {
      setObsidianConfigStatus(`保存失败：${e?.message || String(e)}`, 'error');
    } finally {
      if (btn) btn.disabled = oldDisabled;
    }
  }

  async function ensureObsidianVaultAction() {
    const btn = $('ensureObsidianVault');
    const oldDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    try {
      const vault = String($('obsidianVault')?.value || '').trim();
      const obsidianSyncEnabled = $('obsidianSyncEnabled') ? $('obsidianSyncEnabled').checked : true;
      const { config, obsidian, ensured } = await api('/api/obsidian/ensure', {
        method: 'POST',
        body: JSON.stringify({ vault, obsidianSyncEnabled, saveToConfig: true })
      });
      if (config) applyConfig(config);
      renderObsidianSettingsStatus(obsidian);
      setObsidianConfigStatus(`Vault 已初始化并保存：${ensured}`, 'ok');
    } catch (e) {
      setObsidianConfigStatus(`初始化失败：${e?.message || String(e)}`, 'error');
    } finally {
      if (btn) btn.disabled = oldDisabled;
    }
  }

  function renderObsidianBadgeRec(rec) {
    const badge = $('obsidianSyncBadge');
    if (!badge) return;
    if (!rec || !rec.text) { badge.hidden = true; return; }
    const level = normalizeObsidianLevel(rec.level);
    badge.hidden = false;
    badge.className = `obsidianSyncBadge is-${level}`;
    const time = rec.at ? new Date(rec.at).toLocaleTimeString() : '';
    badge.textContent = `● Obsidian：${rec.text}${time ? ` · ${time}` : ''}`;
    badge.title = `最近一次 Obsidian 同步：${rec.text}${rec.at ? ` @ ${new Date(rec.at).toLocaleString()}` : ''}`;
  }

  function readObsidianHistory() {
    try {
      const raw = storage?.getItem(OBSIDIAN_HISTORY_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }

  function renderObsidianHistory() {
    const list = $('obsidianHistoryList');
    if (!list || !doc) return;
    const arr = readObsidianHistory();
    list.textContent = '';
    if (!arr.length) {
      const li = doc.createElement('li');
      li.className = 'obsidianHistoryEmpty';
      li.textContent = '暂无同步记录';
      list.appendChild(li);
      return;
    }
    for (const item of arr) {
      const level = normalizeObsidianLevel(item.level);
      const li = doc.createElement('li');
      li.className = 'obsidianHistoryItem';
      const t = doc.createElement('span');
      t.className = 'obsidianHistoryTime';
      t.textContent = item.at ? new Date(item.at).toLocaleString() : '';
      const dot = doc.createElement('span');
      dot.className = `obsidianHistoryDot is-${level}`;
      dot.textContent = '●';
      const txt = doc.createElement('span');
      txt.className = 'obsidianHistoryText';
      txt.textContent = item.text || '';
      li.appendChild(t);
      li.appendChild(dot);
      li.appendChild(txt);
      list.appendChild(li);
    }
  }

  function pushObsidianHistory(rec) {
    const arr = readObsidianHistory();
    arr.unshift({ ...rec, id: 'h-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) });
    if (arr.length > OBSIDIAN_HISTORY_LIMIT) arr.length = OBSIDIAN_HISTORY_LIMIT;
    try { storage?.setItem(OBSIDIAN_HISTORY_KEY, JSON.stringify(arr)); } catch {}
    renderObsidianHistory();
  }

  function clearObsidianHistory() {
    try { storage?.removeItem(OBSIDIAN_HISTORY_KEY); } catch {}
    renderObsidianHistory();
  }

  function updateObsidianBadge({ text, level = 'ok', at = Date.now() } = {}) {
    const rec = { text, level: normalizeObsidianLevel(level), at };
    try { storage?.setItem(OBSIDIAN_BADGE_KEY, JSON.stringify(rec)); } catch {}
    renderObsidianBadgeRec(rec);
    pushObsidianHistory(rec);
  }

  function loadObsidianBadge() {
    try {
      const raw = storage?.getItem(OBSIDIAN_BADGE_KEY);
      if (raw) renderObsidianBadgeRec(JSON.parse(raw));
    } catch {}
  }

  async function syncProjectToObsidianAction() {
    const owner = currentNovelProjectOperation('sync-obsidian');
    if (!owner) {
      setStatus('请先读取并识别小说项目，再同步到 Obsidian Vault', 'error');
      return;
    }
    const btn = $('syncProjectToObsidian');
    const oldDisabled = btn ? btn.disabled : false;
    if (btn) btn.disabled = true;
    try {
      const { projectPath, result } = await api('/api/obsidian/sync-project', {
        method: 'POST',
        body: JSON.stringify({ projectPath: owner.projectPath, projectId: owner.projectId })
      });
      if (result?.synced) {
        const count = Number(result.count || 0);
        const skippedCount = Array.isArray(result.skipped) ? result.skipped.length : 0;
        const scopeLabel = result.projectNamespace ? `（${result.projectNamespace}）` : '';
        const skippedNote = skippedCount ? `，跳过 ${skippedCount} 个` : '';
        setStatus(`已将 ${count} 个文件同步到 Obsidian Vault${scopeLabel}${skippedNote}：${projectPath}`, skippedCount ? 'warn' : 'ok');
        updateObsidianBadge({
          text: `项目${scopeLabel}已同步 ${count} 个文件${skippedNote}`,
          level: skippedCount ? 'warn' : 'ok'
        });
      } else if (result?.reason === 'obsidian-disabled') {
        setStatus('Obsidian 同步未启用。请在「设置 → Obsidian Vault 自动同步」中配置 Vault 路径并开启同步', 'warn');
        updateObsidianBadge({ text: '同步未启用（请在设置中配置 Vault）', level: 'warn' });
      } else if (result?.reason === 'vault-unavailable') {
        setStatus('Obsidian Vault 不可用，请在「设置 → Obsidian Vault 自动同步」中检测或初始化 Vault', 'error');
        updateObsidianBadge({ text: 'Vault 不可用，请检查路径权限', level: 'error' });
      } else {
        const reasonMap = {
          'no-project': '未提供有效小说项目路径',
          'project-unavailable': '小说项目目录不存在或无法访问',
          'project-not-directory': '小说项目路径不是目录'
        };
        const detail = reasonMap[result?.reason] || result?.reason || '未知原因';
        setStatus(`未能同步到 Obsidian Vault：${detail}`, 'error');
        updateObsidianBadge({ text: `同步未执行：${detail}`, level: 'error' });
      }
    } catch (e) {
      setStatus(`同步失败：${e?.message || String(e)}`, 'error');
      updateObsidianBadge({ text: `同步失败：${e?.message || String(e)}`, level: 'error' });
    } finally {
      if (btn) btn.disabled = oldDisabled;
    }
  }

  function bindObsidianControls() {
    loadObsidianBadge();
    renderObsidianHistory();
    if ($('clearObsidianHistory')) $('clearObsidianHistory').onclick = () => clearObsidianHistory();
    if ($('pickObsidianVault')) $('pickObsidianVault').onclick = () => pickObsidianVault();
    if ($('saveObsidianConfig')) $('saveObsidianConfig').onclick = () => saveObsidianConfig();
    if ($('checkObsidianStatus')) {
      $('checkObsidianStatus').onclick = () => loadObsidianSettingsStatus({ probeForm: true, showMessage: true })
        .catch(e => setObsidianConfigStatus(`检测失败：${e?.message || String(e)}`, 'error'));
    }
    if ($('ensureObsidianVault')) $('ensureObsidianVault').onclick = () => ensureObsidianVaultAction();
    if ($('syncProjectToObsidian')) $('syncProjectToObsidian').onclick = () => syncProjectToObsidianAction();
  }

  return {
    bindObsidianControls,
    loadObsidianSettingsStatus,
    renderObsidianSettingsStatus,
    updateObsidianBadge,
    clearObsidianHistory
  };
}
