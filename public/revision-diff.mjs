// Pure paragraph-level diff and evidence locator for revision comparison UI.

export function splitParagraphs(text = '') {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean);
}

export function computeParagraphDiff(beforeText = '', afterText = '') {
  const before = splitParagraphs(beforeText);
  const after = splitParagraphs(afterText);
  const beforeChars = [...String(beforeText || '').trim()].length;
  const afterChars = [...String(afterText || '').trim()].length;

  // Trim identical prefix & suffix for speed
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < (before.length - prefix)
    && suffix < (after.length - prefix)
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midBefore = before.slice(prefix, before.length - suffix);
  const midAfter = after.slice(prefix, after.length - suffix);
  const ops = [];

  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: 'equal', text: before[i], beforeIndex: i, afterIndex: i });
  }

  const m = midBefore.length;
  const n = midAfter.length;
  if (m > 0 && n > 0 && m * n <= 160_000) {
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midBefore[i] === midAfter[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midBefore[i] === midAfter[j]) {
        ops.push({ type: 'equal', text: midBefore[i], beforeIndex: prefix + i, afterIndex: prefix + j });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'removed', text: midBefore[i], beforeIndex: prefix + i, afterIndex: -1 });
        i += 1;
      } else {
        ops.push({ type: 'added', text: midAfter[j], beforeIndex: -1, afterIndex: prefix + j });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ type: 'removed', text: midBefore[i], beforeIndex: prefix + i, afterIndex: -1 });
      i += 1;
    }
    while (j < n) {
      ops.push({ type: 'added', text: midAfter[j], beforeIndex: -1, afterIndex: prefix + j });
      j += 1;
    }
  } else {
    for (let i = 0; i < m; i += 1) {
      ops.push({ type: 'removed', text: midBefore[i], beforeIndex: prefix + i, afterIndex: -1 });
    }
    for (let j = 0; j < n; j += 1) {
      ops.push({ type: 'added', text: midAfter[j], beforeIndex: -1, afterIndex: prefix + j });
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const bi = before.length - suffix + k;
    const ai = after.length - suffix + k;
    ops.push({ type: 'equal', text: before[bi], beforeIndex: bi, afterIndex: ai });
  }

  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;
  for (const op of ops) {
    if (op.type === 'added') addedCount += 1;
    else if (op.type === 'removed') removedCount += 1;
    else unchangedCount += 1;
  }

  return {
    beforeChars,
    afterChars,
    charDelta: afterChars - beforeChars,
    addedCount,
    removedCount,
    unchangedCount,
    ops
  };
}

export function summarizeParagraphDiff(diff, baselineLabel = '初稿', targetLabel = '返修') {
  if (!diff) return '';
  const sign = diff.charDelta > 0 ? '+' : '';
  return `${baselineLabel} ${diff.beforeChars} 字 → ${targetLabel} ${diff.afterChars} 字（${sign}${diff.charDelta} 字）· 新增 ${diff.addedCount} 段 / 删改 ${diff.removedCount} 段 / 保留 ${diff.unchangedCount} 段`;
}

export function findEvidenceRange(text = '', evidence = '') {
  const source = String(text || '');
  const needle = String(evidence || '').trim();
  if (!source || !needle) return null;
  const exact = source.indexOf(needle);
  if (exact >= 0) return { start: exact, end: exact + needle.length };

  const normalizeChar = ch => {
    if (ch === '“' || ch === '”' || ch === '「' || ch === '」') return '"';
    if (ch === '‘' || ch === '’' || ch === '『' || ch === '』') return '\'';
    return ch;
  };
  let compactNeedle = '';
  for (const ch of needle) {
    if (!/\s/u.test(ch)) compactNeedle += normalizeChar(ch);
  }
  if (!compactNeedle) return null;
  let compactSource = '';
  const indexMap = [];
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (!/\s/u.test(ch)) {
      compactSource += normalizeChar(ch);
      indexMap.push(i);
    }
  }
  const at = compactSource.indexOf(compactNeedle);
  if (at >= 0) {
    return {
      start: indexMap[at],
      end: indexMap[at + compactNeedle.length - 1] + 1
    };
  }
  // Fallback to first 16 non-whitespace chars so partial/long quotes still scroll nearby
  if (compactNeedle.length > 16) {
    const prefixAt = compactSource.indexOf(compactNeedle.slice(0, 16));
    if (prefixAt >= 0) {
      return {
        start: indexMap[prefixAt],
        end: indexMap[Math.min(indexMap.length - 1, prefixAt + 15)] + 1
      };
    }
  }
  return null;
}
