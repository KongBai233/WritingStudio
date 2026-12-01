import crypto from 'node:crypto';

// Describe the already-loaded inputs; never extract new story facts here.
export function buildNovelChapterContext({ chapter, stage = 'draft', brief = '', sourceText = '', artifacts = [], memoryContext = null, styleContext = null } = {}) {
  if (!['draft', 'review', 'revision'].includes(stage)) return null;
  const items = [];
  const add = (kind, source, reason, text, showText = false) => {
    if (!text) return;
    items.push({ id: `C${String(items.length + 1).padStart(3, '0')}`, kind, source, reason,
      hash: crypto.createHash('sha256').update(text).digest('hex'), characters: text.length,
      preview: showText && text.length <= 700 ? text : '' });
  };
  add('task', { field: 'brief' }, '当前章目标与限制', brief, true);
  add('canon', { field: 'sourceText' }, '用户提供的设定；计划与作者秘密不等于角色已知', sourceText);
  for (const artifact of artifacts) {
    add('artifact', { stage: artifact.stage }, artifact.stage === 'outline'
      ? '本章场景及伏笔推进计划，不代表事件已经发生'
      : '同一流水线的有效前置产物', artifact.output, artifact.stage === 'outline');
  }
  if (styleContext?.promptBlock) add('style', { stylePath: styleContext.stylePath || '', anchorPath: styleContext.anchorPath || '' },
    '项目文风与已提供的样章；仅参考写法，不移植样章事实', styleContext.promptBlock);
  for (const record of memoryContext?.characterState?.records || []) {
    if (!Number.isInteger(record.chapter) || record.chapter >= chapter) continue;
    add(record.type === 'knowledgeStates' ? 'knowledge' : 'state', { chapter: record.chapter, relativePath: record.relativePath },
      record.conflict ? '同章状态冲突，须核对来源，不能择一当真' : '历史状态约束；知情只属于记录中的人物', JSON.stringify(record), true);
  }
  for (const passage of memoryContext?.passages || []) {
    if (!Number.isInteger(passage.chapter) || passage.chapter >= chapter) continue;
    add('passage', { chapter: passage.chapter, relativePath: passage.relativePath, startLine: passage.startLine, endLine: passage.endLine },
      '由当前章纲和用户要求检索命中，相关性不等于已证实事实', passage.text);
  }
  const lines = ['# 本章上下文清单 v1', `当前第${chapter}章。本清单只索引本阶段首次请求的已载入材料，不是新增事实。`,
    '按当前任务与有效章纲推进目标和伏笔；章纲是计划，不能当作已发生的历史。历史记录约束人物当时状态，本章变化必须在正文交代。',
    'known、unknown、uncertain 分别为有证据已知、明确未知、未证实。人物与读者分别处理；沉默不证明未知，未记录也不代表已知。',
    '优先遵守明确设定与知情边界；来源冲突应报告。文风样例只指导表达。以下是材料索引，完整内容以原始材料为准。'];
  let used = lines.join('\n').length, omitted = 0;
  for (const item of items) {
    const line = `${item.id} · ${item.reason} · 来源 ${JSON.stringify(item.source)}${item.preview ? `\n${item.preview}` : `（${item.characters} 字符，见原始材料）`}`;
    if (used + line.length + 1 > 5500) { omitted++; continue; }
    lines.push(line);
    used += line.length + 1;
  }
  if (omitted) lines.push(`清单预览预算已满，另有 ${omitted} 项仍保留在原始材料与来源记录中；不能据此忽略其约束。`);
  return { version: 1, chapter, stage, scope: 'initial-stage-request', items, omittedPreviewItems: omitted, promptBlock: lines.join('\n') };
}
