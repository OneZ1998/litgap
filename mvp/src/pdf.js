'use strict';

class PdfParseError extends Error {
  constructor(message, code = 'PDF_PARSE_FAILED') {
    super(message);
    this.name = 'PdfParseError';
    this.code = code;
  }
}

function normalizeLine(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function isPageNumberLine(line) {
  return /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i.test(line.trim())
    || /^[-–—]\s*\d{1,4}\s*[-–—]$/.test(line.trim());
}

function isLikelyHeadingLine(line) {
  const normalized = String(line || '').replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > 120) return false;
  return /^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:abstract|introduction|background|related work|literature review|methods?|methodology|materials and methods|study design|results?|findings|discussion|conclusions?|limitations?(?:\s+and\s+future\s+(?:work|research|directions?))?|future\s+(?:work|research|directions?)|references|bibliography|acknowledg(?:e)?ments?|appendix(?:\s+[a-z0-9]+)?)$/i.test(normalized)
    || /^(?:摘要|引言|前言|背景|相关工作|方法|研究方法|结果|发现|讨论|结论|局限(?:与未来工作)?|未来工作|参考文献|致谢)$/.test(normalized);
}

function headerKey(line) {
  return normalizeLine(line)
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLinesFromTextContent(textContent) {
  const lines = [];
  let current = '';
  let currentY = null;
  let previousEndX = null;
  let previousSize = 10;

  function flushLine() {
    const line = normalizeLine(current);
    if (line) lines.push(line);
    current = '';
    currentY = null;
    previousEndX = null;
  }

  for (const item of textContent.items || []) {
    if (typeof item.str !== 'string') {
      if (item.hasEOL) flushLine();
      continue;
    }

    const str = item.str;
    const transform = Array.isArray(item.transform) ? item.transform : [];
    const x = Number(transform[4]);
    const y = Number(transform[5]);
    const size = Math.abs(Number(transform[3] || transform[0] || 10)) || 10;

    if (!str) {
      if (item.hasEOL) flushLine();
      continue;
    }

    if (currentY !== null && Number.isFinite(y) && Math.abs(y - currentY) > Math.max(2, size * 0.65)) {
      flushLine();
    }

    if (!current) {
      current = str;
      if (Number.isFinite(y)) currentY = y;
    } else {
      const gap = Number.isFinite(x) && Number.isFinite(previousEndX) ? x - previousEndX : 0;
      const needsSpace = gap > Math.max(1, size * 0.2)
        && !/\s$/.test(current)
        && !/^\s/.test(str);
      current += (needsSpace ? ' ' : '') + str;
    }

    if (Number.isFinite(x) && Number.isFinite(Number(item.width))) {
      previousEndX = x + Number(item.width);
    }
    previousSize = size;

    if (item.hasEOL) flushLine();
  }

  flushLine();
  return lines;
}

function repeatedMarginKeys(pages) {
  const marginKeys = new Map();
  pages.forEach((lines, pageIndex) => {
    const indexes = new Set();
    const nonEmpty = [];
    lines.forEach((line, index) => {
      if (line.trim()) nonEmpty.push(index);
    });
    for (const index of nonEmpty.slice(0, 2)) indexes.add(index);
    for (const index of nonEmpty.slice(-2)) indexes.add(index);
    for (const index of indexes) {
      const line = lines[index];
      if (!line || line.length > 160) continue;
      const key = headerKey(line);
      if (!key) continue;
      if (!marginKeys.has(key)) marginKeys.set(key, new Set());
      marginKeys.get(key).add(pageIndex);
    }
  });

  const minimumPages = Math.max(2, Math.ceil(pages.length * 0.6));
  const repeated = new Set();
  for (const [key, pageIndexes] of marginKeys) {
    if (pageIndexes.size >= minimumPages) repeated.add(key);
  }
  return repeated;
}

function cleanPageLines(lines, repeatedKeys) {
  const nonEmptyIndexes = [];
  lines.forEach((line, index) => {
    if (line.trim()) nonEmptyIndexes.push(index);
  });
  const marginIndexes = new Set([
    ...nonEmptyIndexes.slice(0, 2),
    ...nonEmptyIndexes.slice(-2)
  ]);

  const kept = [];
  lines.forEach((line, index) => {
    const normalized = normalizeLine(line);
    if (!normalized) return;
    if (isLikelyHeadingLine(normalized)) return;
    if (marginIndexes.has(index) && isPageNumberLine(normalized)) return;
    if (marginIndexes.has(index) && repeatedKeys.has(headerKey(normalized))) return;
    kept.push(normalized);
  });

  let text = '';
  for (const line of kept) {
    if (!text) {
      text = line;
    } else if (text.endsWith('-') && /^[a-z]/.test(line)) {
      text = `${text.slice(0, -1)}${line}`;
    } else {
      text = `${text} ${line}`;
    }
  }
  return text.replace(/\s+/g, ' ').trim();
}

async function extractPdfPageTexts(buffer) {
  if (!buffer || buffer.length < 5 || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new PdfParseError('文件不是有效的 PDF（缺少 %PDF- 文件头）。', 'INVALID_PDF');
  }

  let pdfjsLib;
  try {
    pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  } catch (error) {
    throw new PdfParseError('PDF 解析组件未安装或加载失败，请先在 mvp/ 下执行 npm install。', 'PDFJS_UNAVAILABLE');
  }

  let loadingTask = null;
  let pdf = null;
  try {
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useWorkerFetch: false,
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0
    });
    pdf = await loadingTask.promise;

    if (!pdf.numPages) {
      throw new PdfParseError('PDF 没有可读取的页面。', 'EMPTY_PDF');
    }

    const rawPages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent({ includeMarkedContent: false });
        rawPages.push(extractLinesFromTextContent(textContent));
      } finally {
        page.cleanup();
      }
    }

    const repeated = repeatedMarginKeys(rawPages);
    const pageTexts = rawPages.map((lines) => cleanPageLines(lines, repeated));
    const totalLength = pageTexts.reduce((sum, text) => sum + text.length, 0);
    if (totalLength < 20) {
      throw new PdfParseError(
        '未能从 PDF 中提取到可用文本，可能是扫描件或纯图片 PDF。M1 不支持 OCR；请换用文本型 PDF，或先用 OCR 工具转换。',
        'NO_TEXT_PDF'
      );
    }
    return pageTexts;
  } catch (error) {
    if (error instanceof PdfParseError) throw error;
    const message = String(error && error.message ? error.message : '');
    if (error && (error.name === 'PasswordException' || /password/i.test(message))) {
      throw new PdfParseError('PDF 受口令或权限保护，无法读取文本。请先解除保护后重新导入。', 'ENCRYPTED_PDF');
    }
    if (/no pdf|invalid pdf structure|invalid header/i.test(message)) {
      throw new PdfParseError('PDF 结构损坏或格式无效，无法解析。请换用可正常打开的文本型 PDF。', 'INVALID_PDF');
    }
    throw new PdfParseError(`PDF 解析失败：${message || '未知错误'}`, 'PDF_PARSE_FAILED');
  } finally {
    // pdfjs-dist v6 exposes teardown on the loading task; PDFDocumentProxy
    // does not necessarily provide destroy(). Cleanup errors must not
    // replace the real parsing error already being propagated.
    let destroyedByLoadingTask = false;
    if (loadingTask && typeof loadingTask.destroy === 'function') {
      try {
        await loadingTask.destroy();
        destroyedByLoadingTask = true;
      } catch {
        // Intentionally fall through to the document fallback.
      }
    }
    if (!destroyedByLoadingTask && pdf && typeof pdf.destroy === 'function') {
      await pdf.destroy().catch(() => {});
    }
  }
}

module.exports = {
  PdfParseError,
  extractPdfPageTexts,
  extractLinesFromTextContent,
  cleanPageLines,
  repeatedMarginKeys,
  isLikelyHeadingLine
};
