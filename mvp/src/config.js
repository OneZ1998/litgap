'use strict';

const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function portInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : fallback;
}

function normalizeBaseUrl(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

const rawBaseUrl = normalizeBaseUrl(process.env.LLM_BASE_URL);
const llmApiKey = String(process.env.LLM_API_KEY || '').trim();
const llmModel = String(process.env.LLM_MODEL || '').trim();
const llmHasHttpBase = /^https?:\/\//i.test(rawBaseUrl);
const llmConfigured = Boolean(rawBaseUrl && llmApiKey && llmModel && llmHasHttpBase);

let llmConfigError = null;
if (rawBaseUrl && !llmHasHttpBase) {
  llmConfigError = 'LLM_BASE_URL 必须是 http:// 或 https:// 地址';
} else if ((llmApiKey || llmModel) && !llmConfigured) {
  llmConfigError = 'LLM_BASE_URL、LLM_API_KEY、LLM_MODEL 需同时配置才会启用 LLM';
}

const config = {
  version: '0.1.0',
  host: process.env.HOST || '127.0.0.1',
  port: portInt(process.env.PORT, 3000),
  password: process.env.MVP_PASSWORD || 'demo',
  sessionTtlMs: 8 * 60 * 60 * 1000,
  loginWindowMs: 5 * 60 * 1000,
  loginMaxFailures: 5,
  loginLockMs: 5 * 60 * 1000,
  maxFileBytes: 30 * 1024 * 1024,
  maxPapersPerProject: 100,
  maxJsonBodyBytes: 48 * 1024 * 1024,
  analysis: {
    jaccardThreshold: 0.18,
    maxTopicsPerGap: 2
  },
  paths: {
    root: ROOT_DIR,
    data: path.join(ROOT_DIR, 'data'),
    projects: path.join(ROOT_DIR, 'data', 'projects'),
    uploads: path.join(ROOT_DIR, 'data', 'uploads'),
    public: path.join(ROOT_DIR, 'public'),
    sample: path.join(ROOT_DIR, 'sample')
  },
  llm: {
    configured: llmConfigured,
    configError: llmConfigError,
    baseUrl: rawBaseUrl,
    apiKey: llmApiKey,
    model: llmModel,
    timeoutMs: positiveInt(process.env.LLM_TIMEOUT_MS, 60_000),
    endpoint: rawBaseUrl
      ? (/\/chat\/completions$/i.test(rawBaseUrl) ? rawBaseUrl : `${rawBaseUrl}/chat/completions`)
      : ''
  }
};

module.exports = config;
