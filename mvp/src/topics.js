'use strict';

const config = require('./config');

const TYPE_TITLES = {
  method: '面向「{phrase}」的可复现方法与评测研究',
  knowledge: '「{phrase}」的知识边界与未解问题研究',
  evidence: '「{phrase}」证据冲突的独立复核研究',
  practice: '「{phrase}」的真实场景可用性与部署评估'
};

const TYPE_RESEARCH_QUESTIONS = {
  method: '在「{phrase}」相关研究中，如何设计可复现且可比较的方法与评测流程，并检验其在不同数据集或检索条件下的稳定性？',
  knowledge: '围绕「{phrase}」，现有文献尚未回答哪些边界条件与机制问题？这些未解问题可以通过什么研究设计得到可检验的回答？',
  evidence: '针对「{phrase}」相关结论的冲突或不足，需要哪些独立样本、标注协议与复现实验才能形成可复核的证据链？',
  practice: '「{phrase}」在真实研究或应用场景中的可用性、成本与限制是什么？如何设计可重复的实践评估？'
};

const TYPE_INNOVATION = {
  method: '建议把「{phrase}」相关的方法限制转化为可操作的评测变量，采用基线与多条件对照，避免只报告单一场景的结果。',
  knowledge: '建议把“尚未研究/需要未来工作”的线索整理为可检验的知识边界问题，明确前置条件与反例，而不是直接断言研究空白。',
  evidence: '建议把“结论冲突/证据不足”作为研究对象，独立复核原始引句与标注一致性，并报告与既有研究不一致的具体条件。',
  practice: '建议把真实场景中的使用成本、拒绝行为与适用边界纳入评估，而不只报告实验室或基准指标。'
};

const TYPE_DESIGN = {
  method: '建议构建条件矩阵（数据集 × 检索或生成条件 × 评价指标），设置至少一个强基线，记录失败案例并报告不确定性。',
  knowledge: '建议先做范围综述与证据表，再以对照实验或专家访谈检验边界条件；预先写明纳入标准、反例判定和退出条件。',
  evidence: '建议预先登记复核方案：由独立标注者判断引句与主张的关系，计算一致性，复现关键比较并保留可回指锚点。',
  practice: '建议开展纵向现场研究：记录任务、使用日志、人工成本与拒绝行为，辅以半结构访谈；具体方案需按伦理与场地条件调整。'
};

function keywordPhrase(gap) {
  const keywords = Array.isArray(gap.clusterKeywords) ? gap.clusterKeywords.slice(0, 3) : [];
  return keywords.length > 0 ? keywords.join('、') : '当前证据线索';
}

function fill(template, phrase) {
  return String(template).replace(/\{phrase\}/g, phrase);
}

function uniquePaperIds(evidence) {
  const ids = [];
  for (const item of evidence) {
    if (item && item.paperId && !ids.includes(item.paperId)) ids.push(item.paperId);
  }
  return ids;
}

function buildFacts(gapEvidence, paperById) {
  return gapEvidence.map((item) => {
    const paper = paperById.get(item.paperId);
    return {
      evidenceId: item.id,
      paperId: item.paperId,
      paperName: paper ? paper.name : item.paperId,
      page: item.page,
      start: item.start,
      end: item.end,
      quote: item.quote,
      kind: item.kind,
      anchorStatus: item.anchorStatus,
      label: '文献事实'
    };
  });
}

function buildTopic(gap, evidence, paperById, variant) {
  const phrase = keywordPhrase(gap);
  const gapEvidence = gap.evidenceIds
    .map((id) => evidence.get(id))
    .filter(Boolean);
  if (gapEvidence.length === 0) return null;

  const isAlternative = variant === 'verification';
  const title = isAlternative
    ? `复核与复现：「${phrase}」证据链的验证研究`
    : fill(TYPE_TITLES[gap.type] || TYPE_TITLES.method, phrase);
  const rq = isAlternative
    ? `围绕「${phrase}」，现有结论在不同研究设计、样本与标注规则下是否可重复？哪些条件变化会改变结论？`
    : fill(TYPE_RESEARCH_QUESTIONS[gap.type] || TYPE_RESEARCH_QUESTIONS.method, phrase);
  const innovation = isAlternative
    ? '建议将复核与复现前置，明确原始证据、条件偏差与失败报告方式，降低把单篇文献或单条推断当作领域共识的风险。'
    : fill(TYPE_INNOVATION[gap.type] || TYPE_INNOVATION.method, phrase);
  const design = isAlternative
    ? '建议按“原始研究—条件变化—复现结果”三段式设计；记录数据集、检索或生成条件与标注一致性，对无法复现的结果保留原因分析与偏差说明。'
    : fill(TYPE_DESIGN[gap.type] || TYPE_DESIGN.method, phrase);
  const feasibility = `基于当前上传的 ${gap.paperCount} 篇文献和 ${gap.evidenceCount} 条可定位证据，可先完成证据复核、研究问题收敛与小规模预实验设计；外部样本、伦理审查、标注人力与时间成本需另行评估。`;
  const keyRefs = uniquePaperIds(gapEvidence).slice(0, 3);

  return {
    variant,
    gapIds: [gap.id],
    title,
    rq,
    innovation,
    design,
    feasibility,
    keyRefs,
    evidenceIds: [...gap.evidenceIds],
    factVsSuggestion: {
      literatureFacts: buildFacts(gapEvidence, paperById),
      researchSuggestions: ['title', 'rq', 'innovation', 'design', 'feasibility'],
      fieldLabels: {
        title: '研究建议',
        rq: '研究建议',
        innovation: '研究建议',
        design: '研究建议',
        feasibility: '研究建议',
        keyRefs: '文献事实',
        evidenceIds: '文献事实'
      },
      disclaimer: '题目、RQ、创新点、研究设计与可行性均为系统生成的研究建议；文献事实只对应 evidenceIds、keyRefs 及其原文引句。'
    }
  };
}

function buildTopics(gaps, evidence, papers, options = {}) {
  const maxPerGap = Math.min(
    2,
    Math.max(1, Number.isFinite(options.maxTopicsPerGap)
      ? options.maxTopicsPerGap
      : config.analysis.maxTopicsPerGap)
  );
  const evidenceById = new Map((Array.isArray(evidence) ? evidence : []).map((item) => [item.id, item]));
  const paperById = new Map((Array.isArray(papers) ? papers : []).map((paper) => [paper.id, paper]));
  const topics = [];

  for (const gap of Array.isArray(gaps) ? gaps : []) {
    if (!gap || !Array.isArray(gap.evidenceIds) || gap.evidenceIds.length === 0) continue;
    const primary = buildTopic(gap, evidenceById, paperById, 'primary');
    if (!primary) continue;
    topics.push(primary);
    if (maxPerGap >= 2 && gap.confidence === '高') {
      const alternative = buildTopic(gap, evidenceById, paperById, 'verification');
      if (alternative) topics.push(alternative);
    }
  }

  topics.forEach((topic, index) => {
    topic.id = `topic-${String(index + 1).padStart(3, '0')}`;
    topic.createdAt = new Date().toISOString();
  });

  return topics;
}

module.exports = {
  TYPE_TITLES,
  TYPE_RESEARCH_QUESTIONS,
  TYPE_INNOVATION,
  TYPE_DESIGN,
  keywordPhrase,
  buildFacts,
  buildTopic,
  buildTopics
};
