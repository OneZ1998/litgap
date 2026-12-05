'use strict';

const crypto = require('node:crypto');

const CJK_TERMINALS = new Set(['。', '！', '？']);
const TERMINALS = new Set(['.', '!', '?', '。', '！', '？']);
const CLOSERS = new Set(['"', "'", ')', ']', '}', '”', '’', '」', '』', '）', '】']);

const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'almost', 'also', 'although',
  'am', 'among', 'an', 'and', 'any', 'are', 'around', 'as', 'at', 'be', 'because', 'been',
  'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can', 'cannot', 'could',
  'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'either', 'few', 'for', 'from',
  'further', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him',
  'himself', 'his', 'how', 'however', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself',
  'just', 'like', 'made', 'make', 'makes', 'many', 'may', 'me', 'might', 'more', 'most',
  'much', 'must', 'my', 'myself', 'need', 'needed', 'needs', 'no', 'nor', 'not', 'now',
  'of', 'off', 'on', 'once', 'one', 'only', 'or', 'other', 'our', 'ours', 'ourselves',
  'out', 'over', 'own', 'per', 'perhaps', 'provide', 'provided', 'provides', 'rather',
  'same', 'several', 'she', 'should', 'show', 'showed', 'shown', 'shows', 'since', 'so',
  'some', 'still', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves',
  'then', 'there', 'these', 'they', 'this', 'those', 'though', 'through', 'thus', 'to',
  'too', 'toward', 'towards', 'two', 'three', 'four', 'five', 'under', 'until', 'up',
  'upon', 'use', 'used', 'uses', 'using', 'very', 'via', 'was', 'we', 'well', 'were',
  'what', 'when', 'where', 'whether', 'which', 'while', 'who', 'whom', 'why', 'will',
  'with', 'within', 'without', 'would', 'yet', 'you', 'your', 'yours', 'yourself',
  'yourselves', 'study', 'studies', 'paper', 'papers', 'article', 'articles', 'research',
  'researcher', 'researchers', 'work', 'works', 'author', 'authors', 'finding', 'findings',
  'result', 'results', 'report', 'reported', 'reports', 'observe', 'observed', 'observes',
  'find', 'finds', 'found', 'demonstrate', 'demonstrated', 'demonstrates', 'suggest',
  'suggested', 'suggests', 'suggesting', 'limitation', 'limitations', 'limited', 'limit',
  'limits', 'lack', 'lacks', 'lacked', 'future', 'further', 'investigation', 'investigations',
  'unclear', 'contrast', 'conflict', 'conflicts', 'conflicting', 'inconsistency',
  'inconsistent', 'remain', 'remains', 'within', 'across', 'toward', 'new', 'also',
  'however', 'therefore', 'moreover', 'furthermore', 'nevertheless', 'although', 'despite'
]);

const TOKEN_ALIASES = new Map();
[
  ['evaluation', ['evaluate', 'evaluated', 'evaluates', 'evaluating', 'evaluations']],
  ['deployment', ['deploy', 'deployed', 'deploying', 'deployments']],
  ['verification', ['verify', 'verified', 'verifies', 'verifying']],
  ['generalization', ['generalize', 'generalized', 'generalizes', 'generalizing']],
  ['replication', ['replicate', 'replicated', 'replicates', 'replicating']],
  ['annotation', ['annotate', 'annotated', 'annotates', 'annotating']],
  ['comparison', ['compare', 'compared', 'compares', 'comparing']],
  ['observation', ['observe', 'observed', 'observes', 'observing']],
  ['measurement', ['measure', 'measured', 'measures', 'measuring']],
  ['validation', ['validate', 'validated', 'validates', 'validating']]
].forEach(([canonical, variants]) => {
  TOKEN_ALIASES.set(canonical, canonical);
  variants.forEach((variant) => TOKEN_ALIASES.set(variant, canonical));
});

function normalizeNewlines(value) {
  return String(value ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/ /g, ' ')
    .replace(/ /g, ' ')
    .replace(/\u000b/g, '\n');
}

function looksBinary(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (sample.includes(0)) return true;
  let control = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) control += 1;
  }
  return sample.length > 0 && control / sample.length > 0.02;
}

function assertLikelyTextBuffer(buffer) {
  if (looksBinary(buffer)) {
    const error = new Error('文件看起来不是 UTF-8 文本，可能为二进制或非文本格式。');
    error.code = 'NOT_TEXT';
    throw error;
  }
}

function decodeUtf8Strict(buffer) {
  assertLikelyTextBuffer(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buffer);
  } catch {
    const error = new Error('无法按 UTF-8 解码该文本文件，请另存为 UTF-8 后重试。');
    error.code = 'INVALID_UTF8';
    throw error;
  }
}

function sanitizeText(value) {
  return normalizeNewlines(value)
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function buildPagesFromTexts(pageEntries) {
  const pages = [];
  const parts = [];
  let offset = 0;

  pageEntries.forEach((entry, index) => {
    const pageText = sanitizeText(entry.text || '');
    if (pages.length > 0) offset += 2;
    const start = offset;
    const end = start + pageText.length;
    pages.push({
      number: Number.isInteger(entry.number) ? entry.number : index + 1,
      start,
      end,
      textLength: pageText.length
    });
    parts.push(pageText);
    offset = end;
  });

  return {
    text: parts.join('\n\n'),
    pages,
    pageCount: pages.length
  };
}

function buildSinglePage(text) {
  const built = buildPagesFromTexts([{ number: 1, text }]);
  return {
    ...built,
    pageCount: 1
  };
}

function makeParagraphs(pageText, absoluteStart, pageNumber) {
  const paragraphs = [];
  const separator = /[\t ]*\n[\t ]*\n+/g;
  let cursor = 0;
  let index = 0;

  function pushSegment(rawStart, rawText) {
    const leading = rawText.length - rawText.trimStart().length;
    const trailing = rawText.length - rawText.trimEnd().length;
    const value = rawText.trim();
    if (!value) return;
    paragraphs.push({
      text: value,
      start: absoluteStart + rawStart + leading,
      end: absoluteStart + rawStart + rawText.length - trailing,
      page: pageNumber,
      index
    });
    index += 1;
  }

  let match;
  while ((match = separator.exec(pageText)) !== null) {
    pushSegment(cursor, pageText.slice(cursor, match.index));
    cursor = match.index + match[0].length;
  }
  pushSegment(cursor, pageText.slice(cursor));

  if (paragraphs.length === 0 && pageText.trim()) {
    paragraphs.push({
      text: pageText.trim(),
      start: absoluteStart + pageText.length - pageText.trimStart().length,
      end: absoluteStart + pageText.trimEnd().length,
      page: pageNumber,
      index: 0
    });
  }

  return paragraphs;
}

function isAbbreviationPeriod(text, index) {
  const before = text.slice(Math.max(0, index - 12), index);
  return /(?:^|[\s(])(?:e\.g|i\.e|et al|fig|figs|eq|eqs|vs|etc|dr|mr|mrs|ms|prof|no|vol|pp|cf|approx)$/i.test(before);
}

function splitSentences(text, absoluteStart, pageNumber, paragraphIndex) {
  const sentences = [];
  let cursor = 0;

  while (cursor < text.length) {
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
    if (cursor >= text.length) break;

    const start = cursor;
    let end = -1;
    let terminated = false;

    while (cursor < text.length) {
      const char = text[cursor];
      if (!TERMINALS.has(char)) {
        cursor += 1;
        continue;
      }

      let nextIndex = cursor + 1;
      while (nextIndex < text.length && CLOSERS.has(text[nextIndex])) nextIndex += 1;
      const nextChar = text[nextIndex];
      const atBoundary = nextChar === undefined
        || /\s/.test(nextChar)
        || CJK_TERMINALS.has(char);

      let valid = atBoundary;
      if (char === '.' && valid) {
        const before = text[cursor - 1] || '';
        const immediateNext = text[cursor + 1] || '';
        if (/\d/.test(before) && /\d/.test(immediateNext)) valid = false;
        if (isAbbreviationPeriod(text, cursor)) valid = false;
      }

      if (valid) {
        cursor = nextIndex;
        end = nextIndex;
        terminated = true;
        break;
      }
      cursor += 1;
    }

    if (end < 0) {
      end = text.length;
      cursor = text.length;
    }

    let trimmedStart = start;
    let trimmedEnd = end;
    while (trimmedStart < trimmedEnd && /\s/.test(text[trimmedStart])) trimmedStart += 1;
    while (trimmedEnd > trimmedStart && /\s/.test(text[trimmedEnd - 1])) trimmedEnd -= 1;

    const quote = text.slice(trimmedStart, trimmedEnd);
    if (quote.length >= 6 && /[\p{L}\p{N}]/u.test(quote)) {
      sentences.push({
        text: quote,
        start: absoluteStart + trimmedStart,
        end: absoluteStart + trimmedEnd,
        page: pageNumber,
        paragraph: paragraphIndex,
        terminated
      });
    }
  }

  return sentences;
}

function sentenceSegments(paper) {
  if (!paper || !Array.isArray(paper.pages) || typeof paper.text !== 'string') return [];
  const result = [];
  for (const page of paper.pages) {
    const pageText = paper.text.slice(page.start, page.end);
    if (!pageText) continue;
    const paragraphs = makeParagraphs(pageText, page.start, page.number);
    for (const paragraph of paragraphs) {
      result.push(...splitSentences(paragraph.text, paragraph.start, page.number, paragraph.index));
    }
  }
  return result;
}

function stemToken(rawToken) {
  let token = rawToken.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (!token) return '';
  if (token.endsWith("'s")) token = token.slice(0, -2);
  if (TOKEN_ALIASES.has(token)) return TOKEN_ALIASES.get(token);
  if (token.length > 5 && token.endsWith('ies')) token = `${token.slice(0, -3)}y`;
  else if (token.length > 5 && token.endsWith('ing')) token = token.slice(0, -3);
  else if (token.length > 4 && token.endsWith('ed')) token = token.slice(0, -2);
  else if (token.length > 4 && token.endsWith('ly')) token = token.slice(0, -2);
  else if (token.length > 4 && token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us')) {
    token = token.slice(0, -1);
  }
  return TOKEN_ALIASES.get(token) || token;
}

function tokenizeKeywords(text) {
  const tokens = new Set();
  const rawTokens = String(text || '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .split(/[^a-z0-9一-鿿]+/i);
  for (const raw of rawTokens) {
    if (!raw || raw.length < 3 || /^\d+$/.test(raw)) continue;
    if (STOPWORDS.has(raw)) continue;
    const token = stemToken(raw);
    if (!token || token.length < 3 || STOPWORDS.has(token)) continue;
    tokens.add(token);
  }
  return tokens;
}

function jaccard(setA, setB) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  const smaller = setA.size <= setB.size ? setA : setB;
  const larger = setA.size <= setB.size ? setB : setA;
  for (const value of smaller) {
    if (larger.has(value)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function countKeywords(tokenSets) {
  const counts = new Map();
  for (const tokenSet of tokenSets) {
    for (const token of tokenSet) {
      counts.set(token, (counts.get(token) || 0) + 1);
    }
  }
  return counts;
}

function topKeywords(tokenSets, limit = 5) {
  const counts = countKeywords(tokenSets);
  return [...counts.entries()]
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([token]) => token);
}

function pageAtOffset(pages, offset) {
  if (!Array.isArray(pages) || pages.length === 0) return 1;
  for (const page of pages) {
    if (offset >= page.start && offset < page.end) return page.number;
  }
  return pages[pages.length - 1].number;
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex');
}

function titleFromName(name) {
  const base = String(name || '未命名文献').replace(/\\/g, '/').split('/').pop() || '未命名文献';
  return base.replace(/\.(pdf|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim() || base;
}

function truncate(value, max = 320) {
  const string = String(value ?? '');
  return string.length > max ? `${string.slice(0, max)}…` : string;
}

module.exports = {
  STOPWORDS,
  normalizeNewlines,
  sanitizeText,
  assertLikelyTextBuffer,
  decodeUtf8Strict,
  buildPagesFromTexts,
  buildSinglePage,
  makeParagraphs,
  splitSentences,
  sentenceSegments,
  tokenizeKeywords,
  stemToken,
  jaccard,
  countKeywords,
  topKeywords,
  pageAtOffset,
  sha256,
  titleFromName,
  truncate
};
