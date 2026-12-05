'use strict';

const crypto = require('node:crypto');
const textTools = require('./text');

class ExportError extends Error {
  constructor(message, status = 409, code = 'EXPORT_NOT_READY') {
    super(message);
    this.name = 'ExportError';
    this.status = status;
    this.code = code;
  }
}

const KIND_LABELS = {
  limitation: '局限',
  future_work: '未来工作',
  contrast: '对比',
  claim: '结论'
};

function paperView(paper) {
  const preview = paper.text
    ? textTools.truncate(paper.text.replace(/\s+/g, ' ').trim(), 360)
    : '';
  return {
    id: paper.id,
    name: paper.name,
    title: paper.title || textTools.titleFromName(paper.name),
    type: paper.type,
    source: paper.source || 'upload',
    sampleFile: paper.sampleFile || null,
    size: paper.size || 0,
    pageCount: paper.pageCount || (Array.isArray(paper.pages) ? paper.pages.length : 0),
    parseStatus: paper.parseStatus || 'pending',
    parseError: paper.parseError || null,
    textLength: paper.textLength || 0,
    parsedAt: paper.parsedAt || null,
    createdAt: paper.createdAt || null,
    preview
  };
}

function evidenceView(item, paperById) {
  const paper = paperById.get(item.paperId);
  return {
    id: item.id,
    paperId: item.paperId,
    paperName: paper ? paper.name : item.paperId,
    page: item.page,
    paragraph: item.paragraph,
    start: item.start,
    end: item.end,
    quote: item.quote,
    kind: item.kind,
    kindLabel: KIND_LABELS[item.kind] || item.kind,
    cue: item.cue,
    anchorStatus: item.anchorStatus,
    quoteHash: item.quoteHash
  };
}

function toClientProject(project) {
  const paperById = new Map((project.papers || []).map((paper) => [paper.id, paper]));
  const papers = (project.papers || []).map(paperView);

  const evidence = (project.evidence || []).map((item) => evidenceView(item, paperById));
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));

  const gaps = (project.gaps || []).map((gap) => ({
    ...gap,
    evidence: (gap.evidenceIds || []).map((id) => evidenceById.get(id)).filter(Boolean)
  }));

  const topics = (project.topics || []).map((topic) => ({
    ...topic,
    evidence: (topic.evidenceIds || []).map((id) => evidenceById.get(id)).filter(Boolean),
    keyRefPapers: (topic.keyRefs || [])
      .map((id) => paperById.get(id))
      .filter(Boolean)
      .map((paper) => ({ id: paper.id, name: paper.name }))
  }));

  const anchorFailedEvidence = evidence.filter((item) => item.anchorStatus !== 'anchored');
  const parsedPaperCount = papers.filter((paper) => paper.parseStatus === 'parsed').length;

  return {
    id: project.id,
    name: project.name,
    topic: project.topic,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    status: project.status,
    lastError: project.lastError || null,
    resultsStale: Boolean(project.resultsStale),
    papers,
    evidence,
    anchorFailedEvidence,
    gaps,
    topics,
    run: project.run || null,
    counts: {
      paperCount: papers.length,
      parsedPaperCount,
      evidenceCount: evidence.length,
      anchoredEvidenceCount: evidence.length - anchorFailedEvidence.length,
      anchorFailedCount: anchorFailedEvidence.length,
      gapCount: gaps.length,
      topicCount: topics.length
    }
  };
}

function assertExportable(project) {
  if (!project || !project.run) {
    throw new ExportError('请先完成分析再导出。', 409, 'NOT_ANALYZED');
  }
}

function buildJsonExport(project) {
  assertExportable(project);
  const view = toClientProject(project);
  return {
    schemaVersion: 'm1-export-0.1',
    generatedAt: new Date().toISOString(),
    disclosure: '本导出仅基于本轮上传文献，未做引文扩展、文献地图、查新或 OCR。题目、RQ、创新点、研究设计与可行性为系统研究建议；文献事实以 evidence 的原文引句和锚点为准。',
    ...view
  };
}

function inline(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function tableCell(value) {
  return inline(value).replace(/`/g, '\\`');
}

function quoteBlock(value) {
  return String(value ?? '').split(/\r?\n/).map((line) => `> ${line}`).join('\n');
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '未记录';
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} 分 ${rest} 秒`;
}

function buildMarkdownExport(project) {
  assertExportable(project);
  const view = toClientProject(project);
  const run = view.run;
  const lines = [];
  const now = new Date().toISOString();

  lines.push(`# ${inline(view.name)} · 文献缺口与选题报告`);
  lines.push('');
  lines.push(`- 项目 ID：\`${view.id}\``);
  lines.push(`- 研究主题：${inline(view.topic) || '未填写'}`);
  lines.push(`- 导出时间：${now}`);
  lines.push(`- 分析模式：${run.mode === 'llm' ? 'LLM 增强（配置已启用且调用成功）' : '确定性规则（未使用 LLM 结果）'}`);
  lines.push(`- 分析耗时：${formatDuration(run.durationMs)}`);
  lines.push('');
  lines.push('## 范围与免责声明');
  lines.push('');
  lines.push('- 本报告只分析本轮上传的文献，不包含引文扩展、文献地图、查新或 OCR。');
  lines.push('- 缺口是通过关键词聚类得到的**待核查线索**，不是文献已经直接给出的结论。');
  lines.push('- 选题的题目、RQ、创新点、研究设计与可行性均为**研究建议**；文献事实仅以 evidence 中的原文引句及其锚点为准。');
  lines.push('- 锚点校验规则：`paper.text.slice(start, end) === quote`。`anchor_failed` 证据不计入缺口，不进入主结论。');
  if (run.mode !== 'llm') {
    lines.push('- 本轮未使用 LLM 增强结果（未配置、无结果或调用失败回退）。');
  }
  lines.push('');
  lines.push('## 运行摘要');
  lines.push('');
  lines.push('| 项目 | 数值 |');
  lines.push('| --- | --- |');
  lines.push(`| 文献数 | ${view.counts.paperCount}（解析成功 ${view.counts.parsedPaperCount}） |`);
  lines.push(`| 证据数 | ${view.counts.evidenceCount}（anchored ${view.counts.anchoredEvidenceCount}，anchor_failed ${view.counts.anchorFailedCount}） |`);
  lines.push(`| 缺口数 | ${view.counts.gapCount} |`);
  lines.push(`| 选题数 | ${view.counts.topicCount} |`);
  lines.push(`| 运行 ID | \`${run.id}\` |`);
  lines.push('');

  lines.push('## 文献与解析');
  lines.push('');
  if (view.papers.length === 0) {
    lines.push('（无文献）');
  } else {
    lines.push('| 文献 | 类型 | 页数 | 解析状态 | 文本长度 | 备注 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const paper of view.papers) {
      lines.push(`| ${tableCell(paper.name)} | ${tableCell(paper.type)} | ${paper.pageCount || 0} | ${tableCell(paper.parseStatus)} | ${paper.textLength || 0} | ${tableCell(paper.parseError || '')} |`);
    }
  }
  lines.push('');

  if (run.errors && run.errors.length > 0) {
    lines.push('### 运行错误与回退记录');
    lines.push('');
    for (const error of run.errors) {
      lines.push(`- [${inline(error.stage || 'run')}] ${inline(error.paperName || '')} ${inline(error.code || '')}：${inline(error.message || '')}`);
    }
    lines.push('');
  }
  if (run.warnings && run.warnings.length > 0) {
    lines.push('### 提示');
    lines.push('');
    for (const warning of run.warnings) {
      lines.push(`- ${inline(warning)}`);
    }
    lines.push('');
  }
  if (view.anchorFailedEvidence.length > 0) {
    lines.push('### 锚点失败证据（隔离，不计入缺口）');
    lines.push('');
    for (const item of view.anchorFailedEvidence) {
      lines.push(`- \`${item.id}\`（${inline(item.paperName)}，第 ${item.page} 页，字符 [${item.start}, ${item.end})）：${inline(item.quote)}`);
    }
    lines.push('');
  }

  lines.push('## 证据表');
  lines.push('');
  if (view.evidence.length === 0) {
    lines.push('未抽取到证据。');
  } else {
    lines.push('| 证据 ID | 文献 | 页 | 字符区间 | 类型 | 锚点 | 原句 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const item of view.evidence) {
      lines.push(`| \`${item.id}\` | ${tableCell(item.paperName)} | ${item.page} | [${item.start}, ${item.end}) | ${tableCell(item.kindLabel)} | ${tableCell(item.anchorStatus)} | ${tableCell(item.quote)} |`);
    }
  }
  lines.push('');

  lines.push('## 研究缺口');
  lines.push('');
  if (view.gaps.length === 0) {
    lines.push('本轮未形成有 anchored 证据的缺口。可能原因包括：文献数量或主题覆盖不足、正文缺少局限/未来工作/对比类线索、或锚点校验失败。建议补充文献后重新分析。');
  } else {
    for (const gap of view.gaps) {
      lines.push(`### ${gap.id} · ${inline(gap.title)}`);
      lines.push('');
      lines.push(`- 类型：${inline(gap.typeLabel || gap.type)}`);
      lines.push(`- 置信度：${inline(gap.confidence)}（${inline(gap.confidenceReason || '')}）`);
      lines.push(`- 覆盖：${gap.paperCount} 篇文献，${gap.evidenceCount} 条 anchored 证据`);
      lines.push(`- 关键词：${(gap.clusterKeywords || []).map(inline).join('、') || '无'}`);
      lines.push('');
      lines.push(inline(gap.description));
      lines.push('');
      lines.push(`**置信度理由**：${inline(gap.rationale)}`);
      lines.push('');
      lines.push('**证据**');
      lines.push('');
      for (const item of gap.evidence || []) {
        lines.push(`- \`${item.id}\` · ${inline(item.paperName)} · 第 ${item.page} 页 · 字符 [${item.start}, ${item.end}) · ${item.anchorStatus}`);
        lines.push(quoteBlock(item.quote));
        lines.push('');
      }
    }
  }

  lines.push('## 选题建议');
  lines.push('');
  if (view.topics.length === 0) {
    lines.push('本轮没有生成选题（无有证据的缺口）。');
  } else {
    lines.push('> 以下题目、RQ、创新点、研究设计与可行性均为系统研究建议。每个选题的 evidenceIds 与关键文献是文献事实；其中原文引句已在上方缺口证据与证据表中列出。');
    lines.push('');
    for (const topic of view.topics) {
      lines.push(`### ${topic.id} · ${inline(topic.title)}`);
      lines.push('');
      lines.push(`- 关联缺口：${(topic.gapIds || []).map((id) => `\`${id}\``).join('、')}`);
      lines.push(`- 生成类型：${topic.variant === 'verification' ? '验证型扩展建议' : '主建议'}`);
      lines.push('');
      lines.push(`**研究问题（研究建议）**：${inline(topic.rq)}`);
      lines.push('');
      lines.push(`**创新点（研究建议）**：${inline(topic.innovation)}`);
      lines.push('');
      lines.push(`**研究设计（研究建议）**：${inline(topic.design)}`);
      lines.push('');
      lines.push(`**可行性（研究建议）**：${inline(topic.feasibility)}`);
      lines.push('');
      lines.push(`**关键文献（文献事实）**：${(topic.keyRefPapers || []).map((paper) => inline(paper.name)).join('、') || '见 evidenceIds'}`);
      lines.push('');
      lines.push('**证据映射（文献事实）**');
      lines.push('');
      for (const item of topic.evidence || []) {
        lines.push(`- \`${item.id}\` · ${inline(item.paperName)} · 第 ${item.page} 页 · ${item.anchorStatus}`);
        lines.push(quoteBlock(item.quote));
        lines.push('');
      }
    }
  }

  lines.push('## 已知限制');
  lines.push('');
  lines.push('- M1 不支持 OCR，扫描件或无文本层 PDF 无法解析。');
  lines.push('- M1 未实现引文扩展、文献地图、查新、对话追问、规范引用格式与 Word/PDF 导出。');
  lines.push('- 缺口与选题为规则生成（或可选 LLM 文本润色），质量未经真实用户主题评分验证。');
  lines.push('- 存储为本地 JSON 文件，分析为同步执行，无后台队列；重启服务会使登录会话失效。');
  lines.push('');
  lines.push(`---`);
  lines.push(`本报告由 LitGap M1 v0.1.0 生成。导出时间：${now}`);
  lines.push('');

  return lines.join('\n');
}

function safeFilename(id) {
  const token = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || crypto.randomUUID();
  return token;
}

module.exports = {
  ExportError,
  KIND_LABELS,
  toClientProject,
  buildJsonExport,
  buildMarkdownExport,
  formatDuration,
  safeFilename
};
