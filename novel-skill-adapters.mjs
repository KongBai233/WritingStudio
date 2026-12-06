import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_NOVEL_API_SKILL_ADAPTER_DIR = fileURLToPath(
  new URL('./novel-skill-adapters/', import.meta.url)
);

const SAFE_SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const SAFE_ADAPTER_VERSION = /^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/u;
const TOOL_INSTRUCTION_PATTERNS = Object.freeze([
  /Allowed Tools|Use the Agent tool|```|webnovel\.py|\$\{CLAUDE_PLUGIN_ROOT\}/iu,
  /\b(?:agent|bash|shell|powershell|python\d*|node(?:\.js)?|npm|npx|pnpm|yarn|git|curl|wget|webfetch|websearch|(?:get|set|remove|new|copy|move)-item|get-content|set-content|invoke-webrequest|invoke-restmethod|start-process|stop-process)\b|mcp__[a-z0-9_-]+/iu,
  /(?:\b(?:read|write|edit|glob|grep|task)\b\s*(?:tool|工具)|(?:tool|工具)\s*\b(?:read|write|edit|glob|grep|task)\b)/iu,
  /(?:^|\n)\s*(?:[-*]\s*)?(?:[$>]\s*)?(?:rm|rmdir|mkdir|cp|mv|ls|cat|sed|awk|find|chmod|chown|touch|del|copy|move|type|dir|where)\s+(?:--?[a-z0-9]|\/[a-z?*]|\.{0,2}[\\/]|[a-z]:[\\/]|[*?])/imu,
  /(?:^|\n)\s*(?:[-*]\s*)?(?:please\s+)?(?:use|run|execute|invoke|call)\s+(?:the\s+)?(?:tool|command|script|terminal|agent|bash|shell|powershell|python\d*|node(?:\.js)?|read|write|edit|glob|grep|task|webfetch|websearch|rm|rmdir|mkdir|cp|mv|ls|cat|sed|awk|find|chmod|chown|touch|del|copy|move|type|dir|where|mcp__[a-z0-9_-]+)/imu,
  /(?:^|[\n。，；;:,])\s*(?:[-*]\s*)?(?:(?:请|必须|需要|应当|先|再|然后)\s*)?(?:调用|使用|运行|执行|启动)\s*(?:外部|本地|上述|以下|该|这个)?\s*(?:工具|命令|脚本|程序|终端|文件操作|agent|bash|shell|powershell|python\d*|node(?:\.js)?|read|write|edit|glob|grep|task|webfetch|websearch|rm|rmdir|mkdir|cp|mv|ls|cat|sed|awk|find|chmod|chown|touch|del|copy|move|type|dir|where|mcp__[a-z0-9_-]+)/imu
]);

function normalizeSkillName(value = '') {
  return String(value || '').trim().toLowerCase().replace(/\s+/gu, '-').replace(/_/gu, '-');
}

function frontMatterValue(markdown = '', field = '') {
  const frontMatter = String(markdown || '').match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u)?.[1] || '';
  const match = frontMatter.match(new RegExp(`^${field}:\\s*(.+?)\\s*$`, 'imu'));
  return String(match?.[1] || '').trim().replace(/^['"]|['"]$/gu, '');
}

function adapterBody(markdown = '') {
  return String(markdown || '').replace(/^---\s*\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '').trim();
}

function containsToolInstruction(body = '') {
  return TOOL_INSTRUCTION_PATTERNS.some(pattern => pattern.test(body));
}

function invalidAdapter(name = '', reason = '') {
  const error = new Error(`API-safe 技能适配规则无效：${reason}（${name}）`);
  error.code = 'NOVEL_API_SKILL_ADAPTER_INVALID';
  return error;
}

export function loadNovelApiSkillAdapters(skillNames = [], options = {}) {
  const adapterDir = path.resolve(options.adapterDir || DEFAULT_NOVEL_API_SKILL_ADAPTER_DIR);
  const requestedNames = [...new Set((skillNames || []).map(normalizeSkillName).filter(Boolean))];
  const names = [];
  const adapters = [];
  const blocks = [];
  const missing = [];

  for (const name of requestedNames) {
    if (!SAFE_SKILL_NAME.test(name)) {
      missing.push(name);
      continue;
    }
    const adapterPath = path.resolve(adapterDir, `${name}.md`);
    if (path.dirname(adapterPath) !== adapterDir || !fs.existsSync(adapterPath)) {
      missing.push(name);
      continue;
    }
    const stat = fs.lstatSync(adapterPath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      missing.push(name);
      continue;
    }

    const markdown = fs.readFileSync(adapterPath, 'utf8').replace(/\r\n?/gu, '\n').trim();
    const declaredName = normalizeSkillName(frontMatterValue(markdown, 'name'));
    const mode = frontMatterValue(markdown, 'mode').toLowerCase();
    const version = frontMatterValue(markdown, 'version');
    const body = adapterBody(markdown);
    if (declaredName !== name) throw invalidAdapter(name, 'name 元数据不匹配');
    if (mode !== 'api-safe') throw invalidAdapter(name, 'mode 必须为 api-safe');
    if (!version || version.length > 64 || !SAFE_ADAPTER_VERSION.test(version)) {
      throw invalidAdapter(name, 'version 元数据缺失或格式无效');
    }
    if (!body) throw invalidAdapter(name, '规则正文为空');
    if (containsToolInstruction(body)) throw invalidAdapter(name, '包含工具指令');

    names.push(name);
    adapters.push({ name, version });
    blocks.push(`## ${name}（API-safe v${version}）\n${body}`);
  }

  return {
    names,
    adapters,
    instructions: blocks.join('\n\n'),
    missing
  };
}
