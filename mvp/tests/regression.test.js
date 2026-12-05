'use strict';

/**
 * LitGap M1 · Q1 回归测试（Test 角色独立编写）
 *
 * Q1：同一服务进程内，两个全新项目载入同一 6 篇 sample 并分析后，
 * counts 与 gaps/topics 序列必须完全一致（不因随机 paper/project id 漂移）。
 * 同时核验 evidence 新增的 paperName 已落盘且与文献名一致。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
 *     node --test --test-concurrency=1 tests/regression.test.js
 *
 * 本文件不修改实现，只创建并删除带 [TEST] 前缀的自有项目。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const config = require('../src/config');
const store = require('../src/store');
const serverModule = require('../server');

const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const SAMPLE_COUNT = 6;

let server = null;
let baseUrl = '';
let sessionCookie = '';
const createdProjects = new Set();

async function request(pathname, options = {}) {
  const { method = 'GET', body, cookie, headers = {} } = options;
  const finalHeaders = { ...headers };
  if (cookie) finalHeaders.cookie = cookie;
  let payload;
  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!finalHeaders['content-type']) {
      finalHeaders['content-type'] = 'application/json';
    }
  }
  const res = await fetch(baseUrl + pathname, {
    method,
    headers: finalHeaders,
    body: payload
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

function getSetCookie(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

async function login(password = TEST_PASSWORD) {
  const res = await request('/api/login', {
    method: 'POST',
    body: { password }
  });
  const cookies = getSetCookie(res).map((item) => item.split(';')[0]);
  return {
    ...res,
    cookie: cookies.find((item) => item.startsWith('litgap_session=')) || ''
  };
}

async function createProject(name) {
  const res = await request('/api/projects', {
    method: 'POST',
    body: { name, topic: 'citation verification regression' },
    cookie: sessionCookie
  });
  assert.equal(res.status, 201, `创建项目失败：${res.text}`);
  createdProjects.add(res.json.id);
  return res.json;
}

async function analyzeProject(projectId) {
  const sample = await request(`/api/projects/${projectId}/sample`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(sample.status, 200, sample.text);
  assert.equal(sample.json.added, SAMPLE_COUNT);

  const analyzed = await request(`/api/projects/${projectId}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(analyzed.status, 200, analyzed.text);
  return analyzed.json;
}

async function deleteProject(projectId) {
  const res = await request(`/api/projects/${projectId}`, {
    method: 'DELETE',
    cookie: sessionCookie
  });
  createdProjects.delete(projectId);
  return res;
}

before(async () => {
  server = await serverModule.start({ host: '127.0.0.1', port: 0 });
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  }
  for (const id of [...createdProjects]) {
    try {
      await store.deleteProject(id);
    } catch {
      // 已被用例删除或不存在。
    }
  }
});

test('REG-01 同进程两个新项目的 sample 分析 counts/gaps/topics 完全一致', { timeout: 120000 }, async () => {
  const loginResult = await login();
  assert.equal(loginResult.status, 200, loginResult.text);
  sessionCookie = loginResult.cookie;

  const runs = [];
  for (const label of ['A', 'B']) {
    const project = await createProject(`[TEST] REG-01 项目 ${label}`);
    const analyzed = await analyzeProject(project.id);
    assert.equal(analyzed.status, 'analyzed');
    runs.push(analyzed);
  }
  const [first, second] = runs;

  const countKeys = [
    'paperCount',
    'parsedPaperCount',
    'evidenceCount',
    'anchoredEvidenceCount',
    'anchorFailedCount',
    'gapCount',
    'topicCount'
  ];
  for (const key of countKeys) {
    assert.equal(
      first.counts[key],
      second.counts[key],
      `两个新项目的 counts.${key} 不一致：${first.counts[key]} vs ${second.counts[key]}`
    );
  }
  assert.equal(first.counts.paperCount, SAMPLE_COUNT);
  assert.ok(first.counts.evidenceCount > 0);
  assert.ok(first.counts.gapCount > 0);
  assert.ok(first.counts.topicCount > 0);

  const gapSignature = (gap) => ({
    type: gap.type,
    confidence: gap.confidence,
    evidenceCount: gap.evidenceCount,
    title: gap.title
  });
  assert.deepEqual(
    first.gaps.map(gapSignature),
    second.gaps.map(gapSignature),
    '两个新项目的 gaps（type/confidence/evidenceCount/title）序列不一致'
  );
  assert.deepEqual(
    first.topics.map((topic) => topic.title),
    second.topics.map((topic) => topic.title),
    '两个新项目的 topics title 序列不一致'
  );

  // Q1 修复同时要求 evidence.paperName 落盘；直接读项目 JSON 核验。
  const storedPath = path.join(config.paths.projects, `${first.id}.json`);
  const stored = JSON.parse(await fs.readFile(storedPath, 'utf8'));
  assert.equal(stored.evidence.length, first.counts.evidenceCount);
  const paperById = new Map(stored.papers.map((paper) => [paper.id, paper]));
  for (const item of stored.evidence) {
    const paper = paperById.get(item.paperId);
    assert.ok(paper, `证据 ${item.id} 找不到对应文献`);
    assert.equal(
      item.paperName,
      paper.name,
      `证据 ${item.id} 的 paperName 与文献名不一致`
    );
    assert.ok(
      item.paperName.endsWith('.txt'),
      `sample 证据 paperName 应为 sample 文件名，实际 ${item.paperName}`
    );
  }

  const deletedA = await deleteProject(first.id);
  assert.equal(deletedA.status, 200);
  const deletedB = await deleteProject(second.id);
  assert.equal(deletedB.status, 200);
});
