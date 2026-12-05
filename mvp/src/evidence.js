'use strict';

const textTools = require('./text');

const SEED_KINDS = new Set(['limitation', 'future_work', 'contrast']);

const CUE_PATTERNS = {
  future_work: [
    /\bfuture\s+(?:work|research|studies?|investigation|directions?)\b/i,
    /\bfurther\s+(?:work|research|investigations?|studies?)\b/i,
    /\bremains?\s+(?:to be|unclear|unknown|an open)\b/i,
    /\bshould\s+be\s+(?:investigated|explored|tested|studied|examined)\b/i,
    /\bnext\s+steps?\b/i,
    /未来工作|后续研究|进一步研究|有待研究|尚待/
  ],
  limitation: [
    /\blimitations?\b/i,
    /\blimits?\b/i,
    /\blimited\b/i,
    /\bnot\s+tested\b/i,
    /\bdid\s+not\b/i,
    /\bdoes\s+not\b/i,
    /\black(?:s|ed|ing)?\b/i,
    /\bonly\b/i,
    /\bremains?\s+unclear\b/i,
    /\binsufficient\b/i,
    /\bsmall\s+sample\b/i,
    /\bsingle\s+(?:benchmark|dataset|model|site|centre|center|hospital|lab)\b/i,
    /\bconstrained\b/i,
    /\bunable\b/i,
    /局限|不足|尚未|未测试|仅[^，。]{0,12}/
  ],
  contrast: [
    /\bhowever\b/i,
    /\bin\s+contrast\b/i,
    /\bconflict(?:s|ing|ed)?\b/i,
    /\binconsisten(?:t|cy)\b/i,
    /\bcontrary\b/i,
    /\bcontrasts?\b/i,
    /\bwhereas\b/i,
    /\balthough\b/i,
    /\bdespite\b/i,
    /相反|矛盾|不一致|然而/
  ],
  claim: [
    /\bwe\s+(?:show|find|found|demonstrate|demonstrated|report|reported|observe|observed|argue|argued)\b/i,
    /\bresults?\s+(?:indicate|indicated|suggest|suggested|show|showed)\b/i,
    /\bthis\s+(?:suggests|indicates|shows)\b/i,
    /\bevidence\s+(?:suggests|indicates|shows)\b/i,
    /\bsuggest(?:s|ed|ing)?\b/i,
    /表明|显示|发现/
  ]
};

function classifySentence(sentence) {
  for (const kind of ['future_work', 'limitation', 'contrast', 'claim']) {
    for (const pattern of CUE_PATTERNS[kind]) {
      const match = pattern.exec(sentence);
      if (match) {
        return {
          kind,
          cue: match[0]
        };
      }
    }
  }
  return null;
}

function validateAnchor(paper, start, end, quote) {
  if (!paper || typeof paper.text !== 'string') return 'anchor_failed';
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
    return 'anchor_failed';
  }
  return paper.text.slice(start, end) === quote ? 'anchored' : 'anchor_failed';
}

function extractPaperEvidence(paper) {
  if (!paper || typeof paper.text !== 'string' || !Array.isArray(paper.pages)) return [];
  const evidence = [];
  const segments = textTools.sentenceSegments(paper);
  let sequence = 0;

  for (const segment of segments) {
    const wordCount = segment.text.trim().split(/\s+/).filter(Boolean).length;
    // Unpunctuated short lines are usually section headings, not evidence sentences.
    if (!segment.terminated && wordCount <= 12) continue;
    const classification = classifySentence(segment.text);
    if (!classification) continue;

    const start = segment.start;
    const end = segment.end;
    const quote = segment.text;
    const anchorStatus = validateAnchor(paper, start, end, quote);
    sequence += 1;

    evidence.push({
      id: `ev-${paper.id}-${sequence}`,
      paperId: paper.id,
      paperName: paper.name || paper.title || paper.fileName || paper.id,
      page: segment.page,
      paragraph: segment.paragraph,
      start,
      end,
      quote,
      kind: classification.kind,
      cue: classification.cue,
      anchorStatus,
      quoteHash: textTools.sha256(quote)
    });
  }

  return evidence;
}

function summarizeEvidence(evidence) {
  const summary = {
    total: evidence.length,
    anchored: 0,
    anchorFailed: 0,
    byKind: {
      limitation: 0,
      future_work: 0,
      contrast: 0,
      claim: 0
    }
  };
  for (const item of evidence) {
    if (item.anchorStatus === 'anchored') summary.anchored += 1;
    else summary.anchorFailed += 1;
    if (Object.prototype.hasOwnProperty.call(summary.byKind, item.kind)) {
      summary.byKind[item.kind] += 1;
    }
  }
  return summary;
}

module.exports = {
  SEED_KINDS,
  CUE_PATTERNS,
  classifySentence,
  validateAnchor,
  extractPaperEvidence,
  summarizeEvidence
};
