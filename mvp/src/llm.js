'use strict';

const config = require('./config');

class LlmValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LlmValidationError';
    this.code = 'LLM_INVALID_RESPONSE';
  }
}

function isEnabled() {
  return Boolean(config.llm.configured);
}

function compactQuote(value, max = 700) {
  const string = String(value || '').replace(/\s+/g, ' ').trim();
  return string.length > max ? `${string.slice(0, max)}…` : string;
}

function buildPrompt({ gaps, topics, evidence }) {
  const evidenceById = new Map((evidence || []).map((item) => [item.id, item]));
  const data = {
    gaps: gaps.map((gap) => ({
      id: gap.id,
      type: gap.type,
      typeLabel: gap.typeLabel,
      confidence: gap.confidence,
      title: gap.title,
      description: gap.description,
      clusterKeywords: gap.clusterKeywords,
      evidence: gap.evidenceIds.slice(0, 8).map((id) => {
        const item = evidenceById.get(id);
        return item ? {
          id: item.id,
          paperId: item.paperId,
          page: item.page,
          quote: compactQuote(item.quote)
        } : { id };
      })
    })),
    topics: topics.map((topic) => ({
      id: topic.id,
      gapIds: topic.gapIds,
      variant: topic.variant,
      title: topic.title,
      rq: topic.rq,
      innovation: topic.innovation,
      design: topic.design,
      feasibility: topic.feasibility
    }))
  };

  const instructions = {
    task: '在不新增文献事实的前提下，润色并增强已有的研究缺口卡与选题卡。',
    constraints: [
      '只能改写 gaps[].title、gaps[].description 与 topics[] 的 title、rq、innovation、design、feasibility。',
      '不得新增、删除或改动任何 evidence id、gap id、topic id、keyRefs、evidenceIds、factVsSuggestion。',
      '不得声称文献没有做过的结论；不得虚构引用、页码、样本量或结果。',
      '缺口卡必须保留谨慎语气，说明这是待核查线索。',
      '选题卡必须明确区分文献事实与研究建议；所有改写字段仍是研究建议。',
      '输出简体中文（英文术语可保留），返回严格 JSON，不要 Markdown 代码围栏。',
      '必须为 data.gaps 与 data.topics 中的每一个 id 返回条目，不得遗漏。'
    ],
    outputSchema: {
      gaps: [{ id: 'string', title: 'string', description: 'string' }],
      topics: [{
        id: 'string',
        title: 'string',
        rq: 'string',
        innovation: 'string',
        design: 'string',
        feasibility: 'string'
      }]
    },
    data
  };

  return [
    {
      role: 'system',
      content: '你是严谨的科研选题助手。你只改写给定的研究建议文本，不创造文献事实，不添加新的引用或证据。'
    },
    {
      role: 'user',
      content: JSON.stringify(instructions)
    }
  ];
}

function parseJsonLoose(content) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new LlmValidationError('LLM 未返回文本内容。');
  }
  let cleaned = content.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first < 0 || last <= first) {
    throw new LlmValidationError('LLM 返回内容不是 JSON 对象。');
  }
  try {
    return JSON.parse(cleaned.slice(first, last + 1));
  } catch {
    throw new LlmValidationError('LLM 返回的 JSON 无法解析。');
  }
}

function requiredString(object, key, maxLength) {
  if (!object || typeof object[key] !== 'string') {
    throw new LlmValidationError(`LLM 响应字段 ${key} 缺失或类型错误。`);
  }
  const value = object[key].trim();
  if (!value || value.length > maxLength) {
    throw new LlmValidationError(`LLM 响应字段 ${key} 为空或过长。`);
  }
  return value;
}

function validateAndApply(parsed, gaps, topics) {
  if (!parsed || !Array.isArray(parsed.gaps) || !Array.isArray(parsed.topics)) {
    throw new LlmValidationError('LLM 响应缺少 gaps 或 topics 数组。');
  }

  const gapPatchById = new Map();
  for (const item of parsed.gaps) {
    if (!item || typeof item.id !== 'string' || gapPatchById.has(item.id)) {
      throw new LlmValidationError('LLM 缺口条目 ID 无效或重复。');
    }
    gapPatchById.set(item.id, item);
  }
  const topicPatchById = new Map();
  for (const item of parsed.topics) {
    if (!item || typeof item.id !== 'string' || topicPatchById.has(item.id)) {
      throw new LlmValidationError('LLM 选题条目 ID 无效或重复。');
    }
    topicPatchById.set(item.id, item);
  }

  if (gapPatchById.size !== gaps.length || topicPatchById.size !== topics.length) {
    throw new LlmValidationError('LLM 响应未覆盖全部缺口与选题。');
  }

  const nextGaps = gaps.map((gap) => {
    const patch = gapPatchById.get(gap.id);
    if (!patch) throw new LlmValidationError(`LLM 响应遗漏缺口 ${gap.id}。`);
    return {
      ...gap,
      title: requiredString(patch, 'title', 240),
      description: requiredString(patch, 'description', 2200)
    };
  });

  const nextTopics = topics.map((topic) => {
    const patch = topicPatchById.get(topic.id);
    if (!patch) throw new LlmValidationError(`LLM 响应遗漏选题 ${topic.id}。`);
    return {
      ...topic,
      title: requiredString(patch, 'title', 320),
      rq: requiredString(patch, 'rq', 1400),
      innovation: requiredString(patch, 'innovation', 2200),
      design: requiredString(patch, 'design', 2400),
      feasibility: requiredString(patch, 'feasibility', 2200)
    };
  });

  return { gaps: nextGaps, topics: nextTopics };
}

async function enhanceAnalysis({ gaps, topics, evidence }) {
  if (!isEnabled()) {
    return { used: false, reason: 'not_configured' };
  }
  if (!Array.isArray(gaps) || gaps.length === 0 || !Array.isArray(topics) || topics.length === 0) {
    return { used: false, reason: 'no_deterministic_results' };
  }

  const messages = buildPrompt({ gaps, topics, evidence });
  const body = {
    model: config.llm.model,
    temperature: 0.2,
    max_tokens: 4096,
    response_format: { type: 'json_object' },
    messages
  };

  try {
    const response = await fetch(config.llm.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llm.apiKey}`
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.llm.timeoutMs)
    });

    if (!response.ok) {
      throw new Error(`LLM 接口返回 HTTP ${response.status}`);
    }

    const payload = await response.json();
    const content = payload && payload.choices && payload.choices[0]
      && payload.choices[0].message
      ? payload.choices[0].message.content
      : null;
    const parsed = parseJsonLoose(Array.isArray(content)
      ? content.map((part) => part && part.text ? part.text : '').join('')
      : content);
    const enhanced = validateAndApply(parsed, gaps, topics);
    return {
      used: true,
      gaps: enhanced.gaps,
      topics: enhanced.topics,
      model: config.llm.model
    };
  } catch (error) {
    return {
      used: false,
      reason: 'llm_failed',
      error: error && error.message ? String(error.message).slice(0, 500) : 'LLM 调用或校验失败'
    };
  }
}

module.exports = {
  LlmValidationError,
  isEnabled,
  buildPrompt,
  parseJsonLoose,
  validateAndApply,
  enhanceAnalysis
};
