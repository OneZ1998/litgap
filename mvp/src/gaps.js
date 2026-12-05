'use strict';

const config = require('./config');
const textTools = require('./text');
const { SEED_KINDS } = require('./evidence');

const TYPE_META = {
  method: {
    label: '方法缺口',
    summary: '这些线索主要涉及方法设计、验证或评测程序的限制。'
  },
  knowledge: {
    label: '知识缺口',
    summary: '这些线索指向尚未回答的问题、后续研究需求或知识边界。'
  },
  evidence: {
    label: '证据缺口',
    summary: '这些线索涉及结论冲突、不一致或证据链不足。'
  },
  practice: {
    label: '实践缺口',
    summary: '这些线索涉及真实场景、部署、使用成本或实践验证的不足。'
  }
};

const TYPE_ORDER = ['method', 'knowledge', 'evidence', 'practice'];
const PRACTICE_PATTERN = /\b(?:real[\s-]?world|deploy(?:ment|ed|ing)?|field\s+study|clinical|longitudinal|in\s+practice|practical|workflow|hospital|labs?|verification[\s-]+cost|pilot)\b/i;
const CONFIDENCE_ORDER = { 高: 0, 中: 1, 低: 2 };

const KIND_LABELS = {
  limitation: '局限',
  future_work: '未来工作',
  contrast: '对比',
  claim: '结论'
};

function mappedTypeForEvidence(evidence) {
  if (PRACTICE_PATTERN.test(evidence.quote || '')) return 'practice';
  if (evidence.kind === 'limitation') return 'method';
  if (evidence.kind === 'future_work') return 'knowledge';
  if (evidence.kind === 'contrast') return 'evidence';
  return null;
}

function clusterTypeSeeds(seeds, threshold) {
  const clusters = [];

  for (const seed of seeds) {
    const tokenSet = textTools.tokenizeKeywords(seed.quote);
    const comparisonSet = tokenSet.size > 0 ? tokenSet : new Set(['__no_keywords']);

    let bestCluster = null;
    let bestScore = -1;
    for (const cluster of clusters) {
      const score = textTools.jaccard(comparisonSet, cluster.unionSet);
      if (score > bestScore) {
        bestScore = score;
        bestCluster = cluster;
      }
    }

    if (bestCluster && bestScore >= threshold) {
      bestCluster.evidence.push(seed);
      bestCluster.tokenSets.push(tokenSet);
      for (const token of comparisonSet) bestCluster.unionSet.add(token);
    } else {
      clusters.push({
        evidence: [seed],
        tokenSets: [tokenSet],
        unionSet: new Set(comparisonSet)
      });
    }
  }

  return clusters;
}

function confidenceFor(evidenceCount, paperCount) {
  if (paperCount >= 2 && evidenceCount >= 2) {
    return {
      level: '高',
      reason: '覆盖至少 2 篇独立文献，且至少有 2 条 anchored 证据。'
    };
  }
  if (paperCount === 1 && evidenceCount >= 2) {
    return {
      level: '中',
      reason: '目前仅来自 1 篇文献，但包含至少 2 条 anchored 证据。'
    };
  }
  return {
    level: '低',
    reason: '文献覆盖数或 anchored 证据数未达到中、高置信度条件。'
  };
}

function keywordPhrase(keywords) {
  return keywords.length > 0 ? keywords.slice(0, 3).join('、') : '当前证据线索';
}

function gapTitle(type, keywords) {
  const phrase = keywordPhrase(keywords);
  const templates = {
    method: `方法缺口：「${phrase}」相关的方法与评测局限`,
    knowledge: `知识缺口：「${phrase}」相关的未解问题`,
    evidence: `证据缺口：「${phrase}」相关的证据冲突或不足`,
    practice: `实践缺口：「${phrase}」相关的真实场景验证不足`
  };
  return templates[type] || templates.method;
}

function buildDescription(type, evidence, keywords) {
  const paperCount = new Set(evidence.map((item) => item.paperId)).size;
  const kinds = [...new Set(evidence.map((item) => KIND_LABELS[item.kind]).filter(Boolean))];
  const phrase = keywordPhrase(keywords);
  const meta = TYPE_META[type] || TYPE_META.method;
  return `由 ${paperCount} 篇文献中的 ${evidence.length} 条可定位线索（${kinds.join('、') || '种子证据'}）按关键词聚类得到，共同关键词为「${phrase}」。${meta.summary} 这是系统规则推断出的待核查线索，不代表文献已经直接给出该缺口结论。`;
}

function buildRationale(type, evidence, confidence) {
  const paperCount = new Set(evidence.map((item) => item.paperId)).size;
  const evidenceIds = evidence.map((item) => item.id);
  const cited = evidenceIds.slice(0, 10).join('、');
  const suffix = evidenceIds.length > 10 ? ` 等 ${evidenceIds.length} 条` : '';
  return `证据 ${cited}${suffix} 均通过 anchored 校验（paper.text.slice(start, end) === quote）；覆盖 ${paperCount} 篇文献、${evidence.length} 条 anchored 证据。按 M1 置信度规则判为「${confidence.level}」：${confidence.reason}`;
}

function stableSeedKey(item) {
  return [
    String(item.paperName || item.paperId || ''),
    String(item.page || 0).padStart(6, '0'),
    String(item.start || 0).padStart(12, '0'),
    String(item.end || 0).padStart(12, '0'),
    String(item.quote || '')
  ].join('\u0000');
}

function buildGaps(evidence, options = {}) {
  const threshold = Number.isFinite(options.jaccardThreshold)
    ? options.jaccardThreshold
    : config.analysis.jaccardThreshold;
  const seeds = (Array.isArray(evidence) ? evidence : [])
    .filter((item) => item && SEED_KINDS.has(item.kind) && item.anchorStatus === 'anchored')
    .sort((a, b) => {
      const keyA = stableSeedKey(a);
      const keyB = stableSeedKey(b);
      if (keyA < keyB) return -1;
      if (keyA > keyB) return 1;
      return 0;
    });

  const grouped = new Map(TYPE_ORDER.map((type) => [type, []]));
  for (const seed of seeds) {
    const type = mappedTypeForEvidence(seed);
    if (!type || !grouped.has(type)) continue;
    grouped.get(type).push(seed);
  }

  const result = [];
  for (const type of TYPE_ORDER) {
    const typedSeeds = grouped.get(type);
    if (typedSeeds.length === 0) continue;
    const clusters = clusterTypeSeeds(typedSeeds, threshold);

    for (const cluster of clusters) {
      if (cluster.evidence.length === 0) continue;
      const uniquePapers = [...new Set(cluster.evidence.map((item) => item.paperId))];
      const keywords = textTools.topKeywords(cluster.tokenSets, 5);
      const confidence = confidenceFor(cluster.evidence.length, uniquePapers.length);
      const evidenceIds = cluster.evidence.map((item) => item.id);

      result.push({
        type,
        typeLabel: TYPE_META[type].label,
        title: gapTitle(type, keywords),
        description: buildDescription(type, cluster.evidence, keywords),
        confidence: confidence.level,
        confidenceReason: confidence.reason,
        rationale: buildRationale(type, cluster.evidence, confidence),
        evidenceIds,
        paperIds: uniquePapers,
        paperCount: uniquePapers.length,
        evidenceCount: cluster.evidence.length,
        clusterKeywords: keywords,
        seedKinds: [...new Set(cluster.evidence.map((item) => item.kind))],
        anchorFailedCount: 0
      });
    }
  }

  result.sort((a, b) => {
    const confidenceDelta = CONFIDENCE_ORDER[a.confidence] - CONFIDENCE_ORDER[b.confidence];
    if (confidenceDelta !== 0) return confidenceDelta;
    if (b.evidenceCount !== a.evidenceCount) return b.evidenceCount - a.evidenceCount;
    return a.title.localeCompare(b.title, 'zh-CN');
  });

  result.forEach((gap, index) => {
    gap.id = `gap-${String(index + 1).padStart(3, '0')}`;
    gap.createdAt = new Date().toISOString();
  });

  return result;
}

module.exports = {
  TYPE_META,
  TYPE_ORDER,
  KIND_LABELS,
  PRACTICE_PATTERN,
  mappedTypeForEvidence,
  confidenceFor,
  clusterTypeSeeds,
  buildGaps
};
