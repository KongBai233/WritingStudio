const CHINESE_DIGITS = Object.freeze({
  '零': 0,
  '〇': 0,
  '一': 1,
  '二': 2,
  '两': 2,
  '三': 3,
  '四': 4,
  '五': 5,
  '六': 6,
  '七': 7,
  '八': 8,
  '九': 9
});

const CHINESE_UNITS = Object.freeze({
  '十': 10,
  '百': 100,
  '千': 1000,
  '万': 10000
});

const CHINESE_NUMBER_PATTERN = '[零〇一二三四五六七八九十百千万两]+';

function parseChineseInteger(value = '') {
  const text = String(value || '');
  if (!text) return null;
  if (!/[十百千万]/u.test(text)) {
    const digits = [...text].map(character => CHINESE_DIGITS[character]);
    if (digits.some(digit => digit == null)) return null;
    return Number(digits.join(''));
  }

  let total = 0;
  let section = 0;
  let digit = 0;
  for (const character of text) {
    if (Object.hasOwn(CHINESE_DIGITS, character)) {
      digit = CHINESE_DIGITS[character];
      continue;
    }
    const unit = CHINESE_UNITS[character];
    if (!unit) return null;
    if (unit === 10000) {
      section += digit;
      total += (section || 1) * unit;
      section = 0;
    } else {
      section += (digit || 1) * unit;
    }
    digit = 0;
  }
  return total + section + digit;
}

function validChapterNumber(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function parseChapterNumber(value, fallback = 1) {
  const text = String(value ?? '')
    .trim()
    .replace(/[０-９]/g, character => String(character.charCodeAt(0) - 0xFF10));
  const marked = text.match(new RegExp(`第\\s*([0-9]+|${CHINESE_NUMBER_PATTERN})\\s*章`, 'u'))?.[1];
  if (marked) {
    const parsed = /^\d+$/.test(marked) ? Number(marked) : parseChineseInteger(marked);
    return validChapterNumber(parsed) ? parsed : fallback;
  }

  const Arabic = text.match(/\d+/)?.[0];
  if (Arabic) {
    const parsed = Number(Arabic);
    return validChapterNumber(parsed) ? parsed : fallback;
  }

  const Chinese = text.match(new RegExp(`^(${CHINESE_NUMBER_PATTERN})(?:\\s*章)?$`, 'u'))?.[1];
  const parsed = Chinese ? parseChineseInteger(Chinese) : null;
  return validChapterNumber(parsed) ? parsed : fallback;
}

export function formatChapterNumberLabel(value, fallback = '001') {
  const parsed = parseChapterNumber(value, null);
  return validChapterNumber(parsed) ? String(parsed).padStart(3, '0') : fallback;
}
