import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function sourceBetween(start, end) {
  const startIndex = app.indexOf(start);
  const endIndex = app.indexOf(end, startIndex);
  assert.ok(startIndex >= 0 && endIndex > startIndex);
  return app.slice(startIndex, endIndex);
}

function createRefreshHarness() {
  let resolveResponse;
  const response = new Promise(resolve => { resolveResponse = resolve; });
  const elements = Object.fromEntries([
    'realNovelPipelinePrimaryAction', 'realNovelPipelineStopAction', 'novelWorkflowStatus',
    'realNovelPipelineArtifact', 'realNovelPipelineArtifactTitle', 'realNovelPipelineArtifactMeta'
  ].map(id => [id, {}]));
  const scheduled = [];
  const harness = runInNewContext(`
    let novelProjectSessionEpoch = 1;
    let projectPath = '/fixture/book-a';
    let projectId = 'project-a';
    let currentNovelPipeline = {
      id: 'pipeline-a', status: 'running', currentStage: 'revision',
      stages: { revision: { status: 'running' } }
    };
    let realNovelPipelineBusy = true;
    let realNovelPipelineRefreshTimer = null;
    let serialState = { active: false };
    const currentNovelProjectIdentity = () => projectPath;
    const currentNovelProjectId = () => projectId;
    const normalizeNovelProjectPath = value => value;
    const novelPipelineMatchesProject = () => true;
    const stopRealNovelPipelineRefresh = () => { realNovelPipelineRefreshTimer = null; };
    const setTimeout = callback => { scheduled.push(callback); return scheduled.length; };
    const fetch = async () => ({ ok: true, status: 200, json: async () => await response });
    const $ = id => elements[id];
    const setStatus = () => {};
    const renderNovelContextChecklist = () => {};
    const renderNovelStateLedger = () => {};
    const renderNovelExecutionRouter = () => {};
    const realNovelPipelineArtifactStage = () => 'revision';
    const setCurrentNovelPipeline = pipeline => {
      currentNovelPipeline = pipeline;
      renderRealNovelPipeline();
    };
    ${sourceBetween('async function requestRealNovelPipeline(', 'function restoreNovelStructureGateFromServerResponse(')}
    ${sourceBetween('function renderRealNovelPipeline()', 'async function createRealNovelPipeline(')}
    ${sourceBetween('function scheduleRealNovelPipelineRefresh(', 'function realNovelPipelineArtifactStage(')}
    renderRealNovelPipeline();
    ({
      start() { scheduleRealNovelPipelineRefresh(); return scheduled.shift()(); },
      switchTask(changeProject) {
        if (changeProject) {
          novelProjectSessionEpoch += 1;
          projectPath = '/fixture/book-b';
          projectId = 'project-b';
        }
        setCurrentNovelPipeline({
          id: 'pipeline-b', status: 'running', currentStage: 'draft',
          stages: { revision: { status: 'pending' } }
        });
      },
      getState() {
        return { pipelineId: currentNovelPipeline.id, busy: realNovelPipelineBusy,
          banner: elements.novelWorkflowStatus.textContent,
          action: elements.realNovelPipelinePrimaryAction.textContent,
          disabled: elements.realNovelPipelinePrimaryAction.disabled };
      }
    });
  `, { response, elements, scheduled });
  return {
    ...harness,
    scheduled,
    respond(status) {
      resolveResponse({ pipeline: {
        id: 'pipeline-a', status, currentStage: 'revision', nextStage: 'revision',
        blockingIssues: ['正文质量需要返修'],
        stages: { revision: { status, error: status === 'failed' ? '章节保存目录属于另一个小说项目，拒绝跨项目写入' : '' } }
      } });
    }
  };
}

for (const [status, action, banner] of [
  ['failed', '重试失败阶段', '返修阶段失败'],
  ['blocked', '检查冲突并重试', '返修阶段已阻塞'],
  ['stopped', '继续自动技能链', '已停止在返修阶段']
]) {
  test(`polling ${status} releases controls and replaces the running banner`, async () => {
    const harness = createRefreshHarness();
    const refreshing = harness.start();
    harness.respond(status);
    await refreshing;
    const state = harness.getState();
    assert.equal(state.busy, false);
    assert.equal(state.disabled, false);
    assert.equal(state.action, action);
    assert.match(state.banner, new RegExp(banner));
    assert.doesNotMatch(state.banner, /正在执行|请勿重复提交/);
    assert.equal(harness.scheduled.length, 0);
  });
}

test('polling a running pipeline keeps controls locked and schedules the next refresh', async () => {
  const harness = createRefreshHarness();
  const refreshing = harness.start();
  harness.respond('running');
  await refreshing;
  const state = harness.getState();
  assert.equal(state.busy, true);
  assert.equal(state.disabled, true);
  assert.match(state.banner, /正在执行返修阶段/);
  assert.equal(harness.scheduled.length, 1);
});

for (const changeProject of [false, true]) {
  test(`a late terminal poll cannot replace a new ${changeProject ? 'project' : 'pipeline in the same project'}`, async () => {
    const harness = createRefreshHarness();
    const refreshing = harness.start();
    harness.switchTask(changeProject);
    harness.respond('failed');
    await refreshing;
    const state = harness.getState();
    assert.equal(state.pipelineId, 'pipeline-b');
    assert.equal(state.busy, true);
    assert.equal(state.disabled, true);
    assert.match(state.banner, /正在执行写章阶段/);
    assert.equal(harness.scheduled.length, 0);
  });
}
