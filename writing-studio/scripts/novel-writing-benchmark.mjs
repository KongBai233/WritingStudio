import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizeModelProfilesConfig } from '../lib.mjs';
import { BENCHMARK_VARIANTS, CONTINUITY_VARIANTS, BENCHMARK_REQUEST_POLICY, callBenchmarkModel, classifyBenchmarkFailure, createBenchmarkPlan, freezeBenchmarkConfig, loadBenchmarkCases, runWritingBenchmark, writeBenchmarkArtifacts } from '../novel-writing-benchmark.mjs';

const args = process.argv.slice(2);
try {
  const live = args.includes('--live');
  if (live && args.includes('--dry-run')) throw new Error('不能同时使用 --live 与 --dry-run');
  const values = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (['--live', '--dry-run'].includes(arg)) continue;
    if (!['--out', '--seed', '--suite', '--case'].includes(arg) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error('参数无效；支持 --dry-run、--live、--out、--seed、--suite、--case');
    values[arg] = args[++index];
  }
  const suite = values['--suite'] || 'writing';
  if (!['writing', 'continuity'].includes(suite)) throw new Error('未知评测集');
  let cases = loadBenchmarkCases(path.join(import.meta.dirname, '..', 'evals', suite === 'continuity' ? 'novel-continuity' : 'novel-writing'));
  if (values['--case']) cases = cases.filter(item => item.id === values['--case']);
  if (!cases.length) throw new Error('未知评测案例');
  const variants = suite === 'continuity' ? CONTINUITY_VARIANTS : BENCHMARK_VARIANTS;
  const seed = values['--seed'] || 'writing-benchmark-v1';
  if (!live) {
    console.log(JSON.stringify(createBenchmarkPlan(cases, { seed, variants }), null, 2));
  } else {
    const destination = path.resolve(values['--out'] || `novel-benchmark-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`);
    if (fs.existsSync(destination)) throw new Error('输出目录已存在，请指定新目录');
    if (!fs.existsSync(path.dirname(destination))) throw new Error('输出目录的父目录必须存在');
    let rawConfig;
    try { rawConfig = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.hermes', 'writing-studio', 'config.json'), 'utf8')); }
    catch { throw new Error('无法读取网站 API 配置，请先在网站保存配置'); }
    // Reject an invalid saved selection rather than silently selecting the first configured model.
    if (Array.isArray(rawConfig.modelProfiles)) freezeBenchmarkConfig(rawConfig);
    const config = normalizeModelProfilesConfig(rawConfig);
    const frozen = freezeBenchmarkConfig(config);
    const parameters = { temperature: frozen.temperature, maxTokens: 4096 };
    let completed = 0;
    const result = await runWritingBenchmark({ cases, model: frozen.model, parameters, seed, variants, requestPolicy: BENCHMARK_REQUEST_POLICY,
      modelCall: async prompt => {
        try {
          const output = await callBenchmarkModel(frozen, prompt);
          process.stderr.write(`样章调用 ${++completed}/${cases.length * 2} 成功\n`);
          return output;
        } catch (error) {
          const failure = classifyBenchmarkFailure(error);
          process.stderr.write(`样章调用 ${++completed}/${cases.length * 2} 失败：${failure.category}${failure.httpStatus ? ` (${failure.httpStatus})` : ''}\n`);
          throw error;
        }
      }
    });
    writeBenchmarkArtifacts(destination, result);
    console.log(JSON.stringify({ directory: destination, review: path.join(destination, 'blind-review.html'), model: result.model,
      callCount: result.callCount, successfulCalls: result.records.filter(record => record.status === 'generated').length, revisionCount: result.revisionCount }, null, 2));
    if (result.records.some(record => record.status === 'failed')) process.exitCode = 1;
  }
} catch (error) {
  // Provider failures are captured inside runWritingBenchmark; these messages are local validation only.
  console.error(error.message);
  process.exitCode = 1;
}
