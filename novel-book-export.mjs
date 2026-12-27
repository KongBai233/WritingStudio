import crypto from 'node:crypto';
import zlib from 'node:zlib';

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    dosTime: ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f),
    dosDate: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f)
  };
}

export function createZipBuffer(entries = [], now = new Date()) {
  const { dosTime, dosDate } = dosDateTime(now);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameStr = String(entry.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(nameStr, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ''), 'utf8');
    const checksum = crc32(rawBuf);
    const forceStore = entry.store === true;
    let method = 0;
    let payload = rawBuf;
    if (!forceStore && rawBuf.length > 0) {
      const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
      if (deflated.length < rawBuf.length) {
        method = 8;
        payload = deflated;
      }
    }
    const isAsciiOnly = /^[\x00-\x7f]*$/.test(nameStr);
    const flags = (forceStore && isAsciiOnly) ? 0 : 0x0800;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

export function escapeXml(text = '') {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeBookExportFilename(name = '', fallback = 'novel') {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

export function cleanChapterForBookExport(rawText = '', chapterNumber = 1, fallbackTitle = '') {
  let text = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Strip optional YAML frontmatter
  if (text.startsWith('---\n')) {
    const endIdx = text.indexOf('\n---\n', 4);
    if (endIdx > 0 && endIdx < 2000) {
      text = text.slice(endIdx + 5);
    }
  }
  const lines = text.split('\n');
  let title = '';
  let bodyStartIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const mdHeading = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (mdHeading) {
      title = mdHeading[1].trim();
      bodyStartIndex = i + 1;
    } else if (/^第\s*(?:[0-9０-９]{1,4}|[一二三四五六七八九十百千零〇两]+)\s*章/.test(trimmed) && trimmed.length <= 60) {
      title = trimmed;
      bodyStartIndex = i + 1;
    }
    break;
  }
  const normalizedFallback = String(fallbackTitle || '').trim() || `第${String(chapterNumber).padStart(3, '0')}章`;
  const finalTitle = title || normalizedFallback;
  const bodyRaw = lines.slice(bodyStartIndex).join('\n').trim();
  const paragraphs = bodyRaw
    .split(/\n{2,}|\n/)
    .map(p => p.trim())
    .filter(Boolean);
  const body = paragraphs.join('\n\n');
  const charCount = body.replace(/\s+/g, '').length;
  return {
    chapter: Number(chapterNumber) || 0,
    title: finalTitle,
    paragraphs,
    body,
    charCount
  };
}

export function formatBookAsTxt(book = {}) {
  const title = String(book.title || '未命名小说').trim();
  const author = String(book.author || '').trim();
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const totalChars = chapters.reduce((sum, ch) => sum + Number(ch.charCount || 0), 0);
  const exportedAt = book.exportedAt || new Date().toISOString();
  const headerLines = [
    `《${title}》`,
    author ? `作者：${author}` : '',
    `章节数：${chapters.length} 章`,
    `总字数：约 ${totalChars} 字`,
    `导出时间：${exportedAt.replace('T', ' ').slice(0, 19)}`,
    '========================================',
    '',
    '【目录】',
    ...chapters.map((ch, idx) => `${idx + 1}. ${ch.title}`),
    '',
    '========================================',
    ''
  ].filter(line => line !== '');

  const chapterBlocks = chapters.map(ch => {
    const formattedParagraphs = (ch.paragraphs || []).map(p => (/^[　\s]/.test(p) ? p : `　　${p}`));
    return `${ch.title}\n\n${formattedParagraphs.join('\n\n')}`;
  });

  return `${headerLines.join('\n')}\n\n${chapterBlocks.join('\n\n----------------------------------------\n\n')}\n`;
}

export function formatBookAsMarkdown(book = {}) {
  const title = String(book.title || '未命名小说').trim();
  const author = String(book.author || '').trim();
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const totalChars = chapters.reduce((sum, ch) => sum + Number(ch.charCount || 0), 0);
  const exportedAt = book.exportedAt || new Date().toISOString();

  const frontmatter = [
    '---',
    `title: ${JSON.stringify(title)}`,
    ...(author ? [`author: ${JSON.stringify(author)}`] : []),
    `chapters: ${chapters.length}`,
    `word_count: ${totalChars}`,
    `exported_at: ${JSON.stringify(exportedAt)}`,
    '---'
  ].join('\n');

  const toc = chapters.map((ch, idx) => `${idx + 1}. [${ch.title}](#chapter-${String(ch.chapter || idx + 1).padStart(3, '0')})`).join('\n');
  const sections = chapters.map((ch, idx) => {
    const anchor = `chapter-${String(ch.chapter || idx + 1).padStart(3, '0')}`;
    return `<a id="${anchor}"></a>\n\n## ${ch.title}\n\n${ch.body}`;
  });

  return [
    frontmatter,
    '',
    `# ${title}`,
    '',
    `> 共 ${chapters.length} 章 · 约 ${totalChars} 字 · 导出于 ${exportedAt.replace('T', ' ').slice(0, 19)}`,
    '',
    '## 目录',
    '',
    toc,
    '',
    '---',
    '',
    sections.join('\n\n---\n\n'),
    ''
  ].join('\n');
}

export function buildBookEpubBuffer(book = {}) {
  const title = String(book.title || '未命名小说').trim();
  const author = String(book.author || 'Writing Studio').trim();
  const language = String(book.language || 'zh-CN').trim() || 'zh-CN';
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const totalChars = chapters.reduce((sum, ch) => sum + Number(ch.charCount || 0), 0);
  const now = book.exportedAt ? new Date(book.exportedAt) : new Date();
  const modifiedIso = (Number.isNaN(now.getTime()) ? new Date() : now).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const bookId = `urn:uuid:${crypto.createHash('sha256').update(`${title}:${chapters.length}:${totalChars}`).digest('hex').slice(0, 32)}`;

  const css = [
    'body{font-family:"Noto Serif SC","Songti SC","SimSun",serif;line-height:1.85;margin:1.2em 1em;color:#1b1d21;}',
    'h1,h2{font-weight:700;line-height:1.35;margin:1em 0 .8em;}',
    'h1.book-title{font-size:1.7em;text-align:center;margin-top:2.4em;}',
    'p.book-meta{text-align:center;color:#555;text-indent:0;margin:.4em 0;}',
    'h2.chapter-title{font-size:1.3em;border-bottom:1px solid #d5dbe3;padding-bottom:.35em;}',
    'p{text-indent:2em;margin:.6em 0;}',
    'nav ol{list-style:decimal;padding-left:1.5em;}',
    'nav li{margin:.4em 0;}'
  ].join('\n');

  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

  const titleXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1 class="book-title">${escapeXml(title)}</h1>
  <p class="book-meta">作者：${escapeXml(author)}</p>
  <p class="book-meta">共 ${chapters.length} 章 · 约 ${totalChars} 字</p>
  <p class="book-meta">导出时间：${escapeXml(modifiedIso.replace('T', ' ').replace('Z', ''))}</p>
</body>
</html>
`;

  const chapterItems = chapters.map((ch, idx) => {
    const indexStr = String(idx + 1).padStart(4, '0');
    const id = `ch${indexStr}`;
    const href = `chapter-${indexStr}.xhtml`;
    const paragraphsHtml = (ch.paragraphs || []).map(p => `  <p>${escapeXml(p)}</p>`).join('\n');
    const xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(ch.title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h2 class="chapter-title">${escapeXml(ch.title)}</h2>
${paragraphsHtml}
</body>
</html>
`;
    return { id, href, title: ch.title, xhtml };
  });

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language)}" lang="${escapeXml(language)}">
<head>
  <meta charset="utf-8"/>
  <title>目录 - ${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>
      <li><a href="title.xhtml">封面与信息</a></li>
${chapterItems.map(item => `      <li><a href="${item.href}">${escapeXml(item.title)}</a></li>`).join('\n')}
    </ol>
  </nav>
</body>
</html>
`;

  const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(bookId)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(title)}</text></docTitle>
  <navMap>
    <navPoint id="navPoint-0" playOrder="1">
      <navLabel><text>封面与信息</text></navLabel>
      <content src="title.xhtml"/>
    </navPoint>
${chapterItems.map((item, idx) => `    <navPoint id="navPoint-${idx + 1}" playOrder="${idx + 2}">
      <navLabel><text>${escapeXml(item.title)}</text></navLabel>
      <content src="${item.href}"/>
    </navPoint>`).join('\n')}
  </navMap>
</ncx>
`;

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0" xml:lang="${escapeXml(language)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(bookId)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <dc:language>${escapeXml(language)}</dc:language>
    <meta property="dcterms:modified">${escapeXml(modifiedIso)}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="titlepage" href="title.xhtml" media-type="application/xhtml+xml"/>
${chapterItems.map(item => `    <item id="${item.id}" href="${item.href}" media-type="application/xhtml+xml"/>`).join('\n')}
  </manifest>
  <spine toc="ncx">
    <itemref idref="titlepage"/>
${chapterItems.map(item => `    <itemref idref="${item.id}"/>`).join('\n')}
  </spine>
</package>
`;

  const zipEntries = [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: containerXml },
    { name: 'OEBPS/content.opf', data: contentOpf },
    { name: 'OEBPS/nav.xhtml', data: navXhtml },
    { name: 'OEBPS/toc.ncx', data: tocNcx },
    { name: 'OEBPS/style.css', data: css },
    { name: 'OEBPS/title.xhtml', data: titleXhtml },
    ...chapterItems.map(item => ({ name: `OEBPS/${item.href}`, data: item.xhtml }))
  ];

  return createZipBuffer(zipEntries, now);
}

export const BOOK_EXPORT_FORMATS = Object.freeze({
  txt: { ext: 'txt', mime: 'text/plain; charset=utf-8', label: 'TXT 纯文本' },
  md: { ext: 'md', mime: 'text/markdown; charset=utf-8', label: 'Markdown 合集' },
  epub: { ext: 'epub', mime: 'application/epub+zip', label: 'EPUB 电子书' }
});

export function buildBookExportArtifact(book = {}, format = 'txt') {
  const key = String(format || 'txt').trim().toLowerCase();
  const spec = BOOK_EXPORT_FORMATS[key];
  if (!spec) {
    throw new Error(`不支持的导出格式：${format}（仅支持 txt / md / epub）`);
  }
  const safeBase = sanitizeBookExportFilename(book.title || '未命名小说', 'novel');
  const rangeTag = book.rangeTag ? `-${book.rangeTag}` : '';
  const filename = `${safeBase}${rangeTag}.${spec.ext}`;
  let buffer;
  if (key === 'txt') {
    buffer = Buffer.from(formatBookAsTxt(book), 'utf8');
  } else if (key === 'md') {
    buffer = Buffer.from(formatBookAsMarkdown(book), 'utf8');
  } else {
    buffer = buildBookEpubBuffer(book);
  }
  return {
    format: key,
    ext: spec.ext,
    mime: spec.mime,
    label: spec.label,
    filename,
    buffer,
    byteLength: buffer.length
  };
}
