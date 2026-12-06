import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callConfiguredApis, discoverWritingSkills, normalizeModelProfilesConfig } from '../lib.mjs';
import { freezeBenchmarkConfig } from '../novel-writing-benchmark.mjs';
import { runSequentialNovelCheck, readSequentialNovelCheckpoint } from '../novel-sequential-check.mjs';

const sourceText = `原创都市悬疑短篇《旧站寄存单》。仅有林禾与周叔两名出场人物，地点为旧车站值班室和相邻寄存间。林禾为女性，叙述代词统一用“她”；周叔为男性，叙述代词用“他”。林禾想在车站封闭前取回父亲寄存的包，周叔因旧账手续不齐而犹豫。人物声音：林禾问话直接但不愿提父亲；周叔习惯先核对物件、再回答，不用口头禅。允许物件：铜钥匙、登记簿、寄存柜、蓝布包、信封、旧照片。故事开场初始状态：铜钥匙在林禾手里，林禾不知道寄存柜编号；周叔知道编号。此初始状态只描述开篇，后续状态以已完成章节沉淀为准。两人无超自然能力。柜中只有蓝布包，包内是旧照片与信封。不得提前把计划当成已发生事实，不得新增出场人物或支线。每章一个核心场景，叙述自然连贯，保留自然短对白，不靠拆句或重复解释填充篇幅。立项与架构只做简短的本章约束核对，不重写整书计划。`;
const chapters = [
  { brief: '第1章：林禾带铜钥匙来到值班室，周叔要求先核对登记。林禾为争取查看登记簿，把铜钥匙交给周叔保管；章末钥匙仍在周叔处。周叔没有透露柜号，林禾仍不知道编号。以周叔将登记簿推到两人之间结束，只推进到愿意共同核对，不开柜、不拆包。目标800字符。' },
  { brief: '第2章：紧接前章核对登记簿，林禾起初不知道柜号，须通过周叔翻开并指出登记项才得知17号。钥匙仍由周叔保管，不能无交接出现在林禾手中。林禾看见父亲当年留下的领取条件“本人不来，由林禾领取”，选择不再追问父亲为何离开，先请周叔带她去17号柜。本章推进知情与合作，不提前开柜或拆包。目标800字符。' },
  { brief: '第3章：两人来到相邻寄存间的17号柜，承接已经获知的编号。周叔从自己保管处取出铜钥匙交还林禾，林禾开柜取出蓝布包，包内旧照片显示父亲曾在同一车站等候她，兑现前两章寄存线索。信封未拆，林禾先向周叔道谢并选择把信带回再读。不得再写林禾不知柜号或钥匙未经交接转移，也不重复前章达成合作的过程。目标800字符。' }
];
try {
  const args = process.argv.slice(2);
  let live = false, dry = false, resume = false, destination = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--live') live = true;
    else if (args[i] === '--dry-run') dry = true;
    else if (args[i] === '--resume') resume = true;
    else if (args[i] === '--out' && args[i + 1] && !args[i + 1].startsWith('--')) destination = args[++i];
    else throw new Error('参数无效：支持 --live、--dry-run、--resume、--out 目录');
  }
  if (live && dry) throw new Error('不能同时使用 --live 与 --dry-run');
  if (resume && !destination) throw new Error('续验必须指定 --out 原目录');
  if (resume && !live) {
    const { report } = readSequentialNovelCheckpoint(destination);
    console.log(JSON.stringify({ mode: 'dry-run', resume: true, model: report.model, plannedChapters: report.plannedChapters, completedChapters: report.chapters.filter(p => p.status === 'completed').length, nextStage: report.chapters.find(p => p.status !== 'completed')?.currentStage || 'init', sourceText: report.sourceText, maxCalls: 48, budgetMinutes: 60 }, null, 2));
  } else if (!live) {
    console.log(JSON.stringify({ mode: 'dry-run', plannedChapters: 3, targetLength: 800, maxCalls: 48, budgetMinutes: 60, sourceText, chapters }, null, 2));
  } else {
    if (!destination) throw new Error('真实验证必须指定 --out 新目录');
    if (!resume && fs.existsSync(path.resolve(destination))) throw new Error('输出目录已存在，禁止覆盖');
    const raw = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.hermes/writing-studio/config.json'), 'utf8'));
    if (Array.isArray(raw.modelProfiles)) freezeBenchmarkConfig(raw);
    const config = freezeBenchmarkConfig(normalizeModelProfilesConfig(raw));
    const projectRoot = fileURLToPath(new URL('..', import.meta.url));
    const report = await runSequentialNovelCheck({ destination, resume, ...(resume ? {} : { chapters, sourceText }), discoveredSkills: discoverWritingSkills('', { projectRoot }),
      model: config.model, temperature: config.temperature,
      modelCall: (prompt, parameters) => callConfiguredApis(config, prompt, null, parameters),
      onProgress: event => console.log(JSON.stringify(event)) });
    console.log(JSON.stringify({ status: report.status, completedChapters: report.chapters.filter(chapter => chapter.status === 'completed').length,
      calls: report.calls.length, durationMs: report.durationMs, directory: path.resolve(destination) }));
    if (report.status !== 'completed') process.exitCode = 1;
  }
} catch {
  console.error('连续章节检查未能启动或保存，请核对参数、输出目录和已保存的模型配置；不输出原始服务诊断。');
  process.exitCode = 1;
}
