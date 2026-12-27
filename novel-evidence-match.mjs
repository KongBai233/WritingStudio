// Strict-verbatim evidence locators with safe typographic quote/ellipsis/dash normalization.
// Every Hanzi, letter, digit, comma, period, colon, semicolon, question/exclamation mark
// remains strictly matched, and the returned string is always the exact verbatim span from prose.

function escapeRegex(value = '') {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function buildTypographicLinePattern(line = '') {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line.startsWith('……', i)) {
      out += '(?:……|\\.{3,6}|…)';
      i += 2;
      continue;
    }
    const dotRun = line.slice(i).match(/^\.{3,6}/u)?.[0];
    if (dotRun) {
      out += '(?:……|\\.{3,6}|…)';
      i += dotRun.length;
      continue;
    }
    if (line[i] === '…') {
      out += '(?:……|\\.{3,6}|…)';
      i += 1;
      continue;
    }
    if (line.startsWith('——', i) || line.startsWith('--', i)) {
      out += '(?:——|—|--)';
      i += 2;
      continue;
    }
    const ch = line[i];
    if (ch === '"' || ch === '“' || ch === '”' || ch === '「' || ch === '」') {
      out += '["“”「」]';
    } else if (ch === '\'' || ch === '‘' || ch === '’' || ch === '『' || ch === '』') {
      out += '[\'‘’『』]';
    } else {
      out += escapeRegex(ch);
    }
    i += 1;
  }
  return out;
}

function unwrapOuterQuoteWrapper(quote = '') {
  const trimmed = String(quote || '').trim();
  const pairs = [
    ['「', '」'],
    ['“', '”'],
    ['"', '"']
  ];
  for (const [open, close] of pairs) {
    if (!trimmed.startsWith(open) || !trimmed.endsWith(close)) continue;
    const inner = trimmed.slice(open.length, trimmed.length - close.length).trim();
    if (inner.replace(/\s+/gu, '').length < 6) continue;
    if (open !== close && (inner.includes(open) || inner.includes(close))) continue;
    if (open === close && inner.includes(open)) continue;
    return inner;
  }
  return '';
}

function tokenizeContiguousStream(text = '') {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/u.test(ch)) {
      i += 1;
      continue;
    }
    if (text.startsWith('……', i)) {
      tokens.push({ norm: '…', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    const dotRun = text.slice(i).match(/^\.{3,6}/u)?.[0];
    if (dotRun) {
      tokens.push({ norm: '…', start: i, end: i + dotRun.length });
      i += dotRun.length;
      continue;
    }
    if (ch === '…') {
      tokens.push({ norm: '…', start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (text.startsWith('——', i) || text.startsWith('--', i)) {
      tokens.push({ norm: '—', start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '"' || ch === '“' || ch === '”' || ch === '「' || ch === '」') {
      tokens.push({ norm: '"', start: i, end: i + 1 });
    } else if (ch === '\'' || ch === '‘' || ch === '’' || ch === '『' || ch === '』') {
      tokens.push({ norm: '\'', start: i, end: i + 1 });
    } else {
      tokens.push({ norm: ch, start: i, end: i + 1 });
    }
    i += 1;
  }
  return tokens;
}

function matchLinePreserving(source = '', quote = '') {
  if (!quote || !/[\p{L}\p{N}]/u.test(quote)) return '';
  if (source.includes(quote)) return quote;
  const pattern = quote.split(/(?:\r?\n)+/u)
    .map(buildTypographicLinePattern)
    .join('(?:[ \\t]*\\r?\\n)+[ \\t]*');
  return source.match(new RegExp(pattern, 'u'))?.[0] || '';
}

export function locateLinePreservingEvidence(prose = '', evidence = '') {
  const source = String(prose ?? '');
  const quote = typeof evidence === 'string' ? evidence.trim() : '';
  if (!quote || !/[\p{L}\p{N}]/u.test(quote)) return '';
  const direct = matchLinePreserving(source, quote);
  if (direct) return direct;
  const unwrapped = unwrapOuterQuoteWrapper(quote);
  return unwrapped ? matchLinePreserving(source, unwrapped) : '';
}

function matchContiguousReflowed(source = '', quote = '') {
  if (!quote || !/[\p{L}\p{N}]/u.test(quote)) return '';
  if (source.includes(quote)) return quote;
  const quoteTokens = tokenizeContiguousStream(quote);
  if (!quoteTokens.length) return '';
  const sourceTokens = tokenizeContiguousStream(source);
  if (sourceTokens.length < quoteTokens.length) return '';
  const compactQuote = quoteTokens.map(token => token.norm).join('');
  const compactSource = sourceTokens.map(token => token.norm).join('');
  const matchAt = compactSource.indexOf(compactQuote);
  if (matchAt < 0) return '';
  const start = sourceTokens[matchAt].start;
  const end = sourceTokens[matchAt + quoteTokens.length - 1].end;
  return source.slice(start, end);
}

export function locateContiguousReflowedEvidence(prose = '', evidence = '') {
  const source = String(prose ?? '');
  const quote = typeof evidence === 'string' ? evidence.trim() : '';
  if (!quote || !/[\p{L}\p{N}]/u.test(quote)) return '';
  const direct = matchContiguousReflowed(source, quote);
  if (direct) return direct;
  const unwrapped = unwrapOuterQuoteWrapper(quote);
  return unwrapped ? matchContiguousReflowed(source, unwrapped) : '';
}
