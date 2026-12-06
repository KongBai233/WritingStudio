// History task persistence, project-scoped listing, and continuation payload building.
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeContainedPath, normalizeProjectPathIdentity, novelProjectIdentityFromValues } from './project-ownership.mjs';

function safeTaskId(id) {
  return String(id || '').replace(/[^A-Za-z0-9._-]/g, '');
}

export function preview(text = '', max = 180) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function ensureHistoryDir(historyDir) {
  fs.mkdirSync(historyDir, { recursive: true });
}

function sanitizeHistoryValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeHistoryValue);
  if (!value || typeof value !== 'object') return value;
  const sanitized = {};
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:runtime|apiKey|token|secret|authorization)$/i.test(key)) continue;
    sanitized[key] = sanitizeHistoryValue(item);
  }
  return sanitized;
}

export function saveHistoryTask(historyDir, task = {}) {
  ensureHistoryDir(historyDir);
  const now = new Date();
  const id = `task-${now.toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
  const filePath = path.join(historyDir, `${id}.json`);
  assertSafeContainedPath(historyDir, filePath, '历史任务写入路径');
  const input = sanitizeHistoryValue(task.input || {});
  if (String(input.projectPath || '').trim()) {
    input.projectId = String(input.projectId || '').trim().toLowerCase();
    input.projectIdentity = novelProjectIdentityFromValues(input.projectPath, input.projectId);
  } else {
    delete input.projectId;
    delete input.projectIdentity;
  }
  const record = {
    id,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    title: input.title || task.title || '未命名任务',
    genre: input.genre || task.genre || 'article',
    taskType: input.taskType || task.taskType || 'create',
    input,
    output: task.output || '',
    rawOutput: task.rawOutput || task.output || '',
    review: task.review || null,
    score: task.score || null,
    prompt: task.prompt || '',
    reviewPrompt: task.reviewPrompt || '',
    reviewRawOutput: task.reviewRawOutput || ''
  };
  assertSafeContainedPath(historyDir, filePath, '历史任务写入路径');
  fs.writeFileSync(filePath, JSON.stringify(record, null, 2));
  return record;
}

function normalizeHistoryProjectPath(value = '') {
  return normalizeProjectPathIdentity(value);
}

export function historyTaskMatchesProject(task = null, projectPath = '', projectId = '') {
  const expectedProjectId = String(projectId || '').trim().toLowerCase();
  const actualProjectId = String(task?.input?.projectId || '').trim().toLowerCase();
  if (expectedProjectId && actualProjectId !== expectedProjectId) return false;
  const expected = novelProjectIdentityFromValues(projectPath, expectedProjectId);
  const actual = normalizeHistoryProjectPath(task?.input?.projectIdentity || task?.input?.projectPath || '');
  return Boolean(expected && actual && expected === actual);
}

export function listHistoryTasks(historyDir, limit = 50, options = {}) {
  if (!fs.existsSync(historyDir)) return [];
  const requestedProjectPath = String(options.projectPath || '').trim();
  const requestedProjectId = String(options.projectId || '').trim();
  const count = Math.max(0, Number.parseInt(limit, 10) || 0);
  return fs.readdirSync(historyDir)
    .filter(file => String(file).endsWith('.json'))
    .map(file => {
      try {
        const filePath = path.join(historyDir, file);
        assertSafeContainedPath(historyDir, filePath, '历史任务读取路径');
        const task = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const projectPath = String(task.input?.projectPath || '').trim();
        const genre = String(task.input?.genre || task.genre || '').trim().toLowerCase();
        const isNovelTask = genre === 'novel' || Boolean(String(task.input?.novelAction || '').trim());
        if (requestedProjectPath) {
          if (!historyTaskMatchesProject(task, requestedProjectPath, requestedProjectId)) return null;
        } else if (projectPath || isNovelTask) {
          return null;
        }
        return {
          id: task.id || path.basename(file, '.json'),
          createdAt: task.createdAt || '',
          updatedAt: task.updatedAt || task.createdAt || '',
          title: task.title || task.input?.title || '未命名任务',
          genre: task.genre || task.input?.genre || 'article',
          taskType: task.taskType || task.input?.taskType || 'create',
          projectPath,
          scoreTotal: task.review?.total ?? task.score?.total ?? null,
          outputPreview: preview(task.output, 220),
          sourcePreview: preview(task.input?.sourceText || task.input?.brief || '', 220)
        };
      } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, count);
}

export function selectRecentHistoryFiles(files = [], limit = 50) {
  const count = Math.max(0, Number.parseInt(limit, 10) || 0);
  return files
    .filter(file => String(file).endsWith('.json'))
    .sort((a, b) => String(b).localeCompare(String(a)))
    .slice(0, count);
}

export function readHistoryTask(historyDir, id) {
  const clean = safeTaskId(id);
  if (!clean) throw new Error('missing history task id');
  const filePath = path.join(historyDir, `${clean}.json`);
  if (!fs.existsSync(filePath)) throw new Error('history task not found');
  assertSafeContainedPath(historyDir, filePath, '历史任务读取路径');
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function buildContinuationInput(task = {}, instruction = '', taskType = 'polish') {
  const input = task.input || {};
  const priorBrief = input.brief ? `原始需求：\n${input.brief}\n\n` : '';
  const userInstruction = instruction || '请基于历史任务继续优化。';
  return {
    ...input,
    taskType,
    genre: input.genre || task.genre || 'article',
    title: input.title || task.title || '',
    brief: `${priorBrief}继续处理要求：\n${userInstruction}`.trim(),
    sourceText: [
      input.sourceText ? `原始参考/前文：\n${input.sourceText}` : '',
      task.output ? `上次输出：\n${task.output}` : '',
      task.score ? `上次自动评分：\n${JSON.stringify(task.score, null, 2)}` : ''
    ].filter(Boolean).join('\n\n---\n\n')
  };
}

