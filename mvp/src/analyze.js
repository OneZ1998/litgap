'use strict';

const crypto = require('node:crypto');
const config = require('./config');
const store = require('./store');
const textTools = require('./text');
const { extractPdfPageTexts } = require('./pdf');
const { extractPaperEvidence } = require('./evidence');
const { buildGaps } = require('./gaps');
const { buildTopics } = require('./topics');
const llm = require('./llm');

class AnalysisError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'AnalysisError';
    this.status = options.status || 500;
    this.code = options.code || 'ANALYSIS_FAILED';
    this.details = options.details || null;
    this.projectSaved = Boolean(options.projectSaved);
  }
}

async function parseStoredPaper(project, paper) {
  const buffer = await store.readPaperFile(paper.storedPath);
  let parsed;
  if (paper.type === 'pdf') {
    const pageTexts = await extractPdfPageTexts(buffer);
    parsed = textTools.buildPagesFromTexts(pageTexts.map((text, index) => ({
      number: index + 1,
      text
    })));
  } else if (paper.type === 'txt' || paper.type === 'md') {
    const raw = textTools.decodeUtf8Strict(buffer);
    parsed = textTools.buildSinglePage(raw);
  } else {
    throw new Error('不支持的文献类型。');
  }

  if (!parsed.text || !parsed.text.trim()) {
    const error = new Error('文献内容为空或只有空白字符。');
    error.code = 'EMPTY_TEXT';
    throw error;
  }

  return {
    ...paper,
    title: paper.title || textTools.titleFromName(paper.name),
    text: parsed.text,
    pages: parsed.pages,
    pageCount: parsed.pageCount,
    textLength: parsed.text.length,
    parseStatus: 'parsed',
    parseError: null,
    parsedAt: new Date().toISOString()
  };
}

function errorInfo(error, paper) {
  return {
    stage: 'parse',
    paperId: paper ? paper.id : null,
    paperName: paper ? paper.name : null,
    code: error && error.code ? error.code : 'PARSE_FAILED',
    message: error && error.message ? error.message : '解析失败。'
  };
}

async function analyzeProject(project) {
  if (!project || !Array.isArray(project.papers) || project.papers.length === 0) {
    throw new AnalysisError('项目中还没有文献，请先上传 PDF/TXT/MD 或载入示例语料。', {
      status: 422,
      code: 'NO_PAPERS'
    });
  }

  const startedAt = new Date();
  const startedMs = Date.now();
  const parsedPapers = [];
  const evidence = [];
  const errors = [];
  const warnings = [];

  for (const paper of project.papers) {
    try {
      const parsed = await parseStoredPaper(project, paper);
      const paperEvidence = extractPaperEvidence(parsed);
      evidence.push(...paperEvidence);
      parsedPapers.push(parsed);
    } catch (error) {
      const info = errorInfo(error, paper);
      errors.push(info);
      const previousText = typeof paper.text === 'string' ? paper.text : '';
      const previousPages = Array.isArray(paper.pages) ? paper.pages : [];
      parsedPapers.push({
        ...paper,
        // Keep a previously parsed text so old results retained on a failed
        // re-analysis remain anchor-verifiable; parseStatus still exposes failure.
        text: previousText,
        pages: previousPages,
        pageCount: previousPages.length,
        textLength: previousText.length,
        parseStatus: 'failed',
        parseError: info.message,
        parsedAt: new Date().toISOString()
      });
    }
  }

  const parsedCount = parsedPapers.filter((paper) => paper.parseStatus === 'parsed').length;
  const failedCount = parsedPapers.length - parsedCount;
  if (parsedCount === 0) {
    const firstReason = errors.find((item) => item.message)?.message || '';
    const message = `没有文献解析成功，无法继续分析。${firstReason ? `首个错误：${firstReason} ` : ''}请确认文件是文本型 PDF、TXT 或 MD；扫描件需要先做 OCR。`;
    const failedProject = {
      ...project,
      papers: parsedPapers,
      status: 'error',
      lastError: message,
      resultsStale: true
    };
    await store.saveProject(failedProject);
    throw new AnalysisError(message, {
      status: 422,
      code: 'NO_PARSEABLE_PAPERS',
      details: { papers: errors },
      projectSaved: true
    });
  }

  if (failedCount > 0) {
    warnings.push(`${failedCount} 篇文献解析失败，已跳过；其余 ${parsedCount} 篇继续分析。`);
  }
  if (parsedPapers.length < 10) {
    warnings.push('当前文献少于 10 篇，跨文献缺口识别的质量可能有限，建议补充文献后重新分析。');
  }

  const anchorFailedCount = evidence.filter((item) => item.anchorStatus !== 'anchored').length;
  if (anchorFailedCount > 0) {
    warnings.push(`${anchorFailedCount} 条证据锚点校验失败，已隔离且不参与缺口生成。`);
  }

  let gaps = buildGaps(evidence, {
    jaccardThreshold: config.analysis.jaccardThreshold
  }).map((gap) => ({ ...gap, projectId: project.id }));
  let topics = buildTopics(gaps, evidence, parsedPapers, {
    maxTopicsPerGap: config.analysis.maxTopicsPerGap
  });
  topics = topics.map((topic) => ({ ...topic, projectId: project.id }));

  if (evidence.length === 0) {
    warnings.push('未抽取到任何线索句。M1 只识别 limitation / future_work / contrast / claim 线索；请确认文献正文包含可解析的英文或中文句子。');
  } else if (gaps.length === 0) {
    warnings.push('有线索句，但没有形成有 anchored 证据的缺口。请检查文献是否包含局限、未来工作或对比类表述，或补充文献。');
  }

  let mode = 'deterministic';
  const llmInfo = {
    configured: llm.isEnabled(),
    used: false,
    model: llm.isEnabled() ? config.llm.model : null,
    note: llm.isEnabled()
      ? '已配置 LLM，尝试增强缺口与选题文本。'
      : '未配置 LLM，使用确定性规则分析，未发起外部网络调用。'
  };

  if (llm.isEnabled() && gaps.length > 0 && topics.length > 0) {
    const enhancement = await llm.enhanceAnalysis({ gaps, topics, evidence });
    if (enhancement.used) {
      gaps = enhancement.gaps;
      topics = enhancement.topics;
      mode = 'llm';
      llmInfo.used = true;
      llmInfo.note = 'LLM 增强成功；证据 ID、锚点、缺口类型与置信度保持确定性结果不变。';
    } else {
      llmInfo.error = enhancement.error || enhancement.reason || 'LLM 调用失败';
      llmInfo.note = 'LLM 增强失败或 JSON 校验未通过，已回退确定性结果。';
      errors.push({
        stage: 'llm',
        code: 'LLM_FALLBACK',
        message: llmInfo.error
      });
      warnings.push('LLM 增强未生效，已回退到确定性结果；缺口与选题仍由 anchored 证据生成。');
    }
  } else if (llm.isEnabled()) {
    llmInfo.note = '已配置 LLM，但本轮没有可增强的缺口/选题，未发起 LLM 调用。';
  } else if (config.llm.configError) {
    warnings.push(`LLM 配置不完整，未发起网络调用：${config.llm.configError}`);
  }

  const finishedAt = new Date();
  const run = {
    id: crypto.randomUUID(),
    projectId: project.id,
    mode,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: Date.now() - startedMs,
    paperCount: parsedPapers.length,
    parsedPaperCount: parsedCount,
    failedPaperCount: failedCount,
    evidenceCount: evidence.length,
    anchoredEvidenceCount: evidence.length - anchorFailedCount,
    anchorFailedCount,
    gapCount: gaps.length,
    topicCount: topics.length,
    errors,
    warnings,
    llm: llmInfo,
    options: {
      jaccardThreshold: config.analysis.jaccardThreshold,
      maxTopicsPerGap: config.analysis.maxTopicsPerGap
    }
  };

  const updated = {
    ...project,
    papers: parsedPapers,
    evidence,
    gaps,
    topics,
    run,
    status: 'analyzed',
    lastError: null,
    resultsStale: false
  };
  await store.saveProject(updated);
  return updated;
}

module.exports = {
  AnalysisError,
  parseStoredPaper,
  analyzeProject
};
