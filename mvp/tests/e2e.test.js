'use strict';

/**
 * LitGap M1 · 端到端测试（Test 角色独立编写）
 *
 * 以独立子进程启动 server.js（默认测试端口 3101，可用 E2E_PORT 覆盖），
 * 走完整主链路：登录 → 建项目 → 载入 sample → analyze → gaps → topics →
 * export.md/export.json → 删除项目。并记录 6 篇 sample 的分析耗时。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo E2E_PORT=3101 \
 *     node --test --test-concurrency=1 tests/e2e.test.js
 *
 * 注意：
 * - 3101 与主会话默认端口隔离；若被占用可设 E2E_PORT=3103 等空闲端口。
 * - 本测试只记录耗时，不宣称满足 AC6 的 15 分钟目标。
 * - 测试创建的项目在用例内删除，after 钩子兜底清理。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const config = require('../src/config');
const store = require('../src/store');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.E2E_PORT || 3101);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const SAMPLE_COUNT = 6;

let child = null;
let childLogs = '';
let sessionCookie = '';
const createdProjects = new Set();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function b64(value) {
  return Buffer.from(String(value), 'utf8').toString('base64');
}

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
  const res = await fetch(BASE_URL + pathname, {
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

async function createProject(name, topic = '') {
  const res = await request('/api/projects', {
    method: 'POST',
    body: { name, topic },
    cookie: sessionCookie
  });
  assert.equal(res.status, 201, `创建项目失败：${res.text}`);
  createdProjects.add(res.json.id);
  return res.json;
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
  child = spawn(process.execPath, ['server.js'], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      MVP_PASSWORD: TEST_PASSWORD,
      LLM_BASE_URL: '',
      LLM_API_KEY: '',
      LLM_MODEL: ''
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  child.stdout.on('data', (chunk) => {
    childLogs += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    childLogs += chunk.toString();
  });

  let healthy = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // 端口尚未监听，继续等待。
    }
    await delay(250);
  }
  assert.ok(
    healthy,
    `E2E 服务未能在 ${BASE_URL} 启动。子进程输出：\n${childLogs}`
  );
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      delay(5000)
    ]);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
      await delay(500);
    }
  }
  for (const id of [...createdProjects]) {
    try {
      await store.deleteProject(id);
    } catch {
      // 用例已删除或不存在。
    }
  }
});

test('E2E-01 独立进程启动：健康检查、静态页与 deterministic 模式', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.service, 'litgap-mvp');
  assert.equal(health.json.version, config.version);
  assert.equal(health.json.mode, 'deterministic');
  assert.equal(health.json.llmConfigured, false);
  assert.ok(Number.isInteger(health.json.limits.maxFileBytes));
  assert.ok(Number.isInteger(health.json.limits.maxPapersPerProject));

  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') || '', /text\/html/);
  assert.ok(home.text.includes('<html'));
});

test('E2E-02 登录→建项目→sample→analyze→gaps→topics→导出→删除', { timeout: 180000 }, async () => {
  const loginResult = await login();
  assert.equal(loginResult.status, 200, loginResult.text);
  assert.ok(loginResult.cookie);
  sessionCookie = loginResult.cookie;

  const project = await createProject('[TEST] E2E 全链路', 'citation verification');
  const projectId = project.id;

  const sample = await request(`/api/projects/${projectId}/sample`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(sample.status, 200);
  assert.equal(sample.json.added, SAMPLE_COUNT);
  assert.equal(sample.json.project.papers.length, SAMPLE_COUNT);

  const analyzeStart = Date.now();
  const analyzed = await request(`/api/projects/${projectId}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  const analyzeWallMs = Date.now() - analyzeStart;
  assert.equal(analyzed.status, 200, analyzed.text);
  const view = analyzed.json;

  assert.equal(view.status, 'analyzed');
  assert.equal(view.counts.paperCount, SAMPLE_COUNT);
  assert.equal(view.counts.parsedPaperCount, SAMPLE_COUNT);
  assert.ok(view.counts.evidenceCount >= 6);
  assert.equal(view.counts.anchorFailedCount, 0);
  assert.equal(view.counts.anchoredEvidenceCount, view.counts.evidenceCount);
  assert.ok(view.counts.gapCount >= 1);
  assert.ok(view.counts.topicCount >= view.counts.gapCount);
  assert.equal(view.run.mode, 'deterministic');
  assert.ok(Number.isFinite(view.run.durationMs) && view.run.durationMs >= 0);
  console.log(
    `# PERF e2e papers=${SAMPLE_COUNT} analyzeWallMs=${analyzeWallMs} runDurationMs=${view.run.durationMs} evidence=${view.counts.evidenceCount} gaps=${view.counts.gapCount} topics=${view.counts.topicCount}`
  );

  // 独立读取项目 JSON，重新执行锚点切片校验（不复用接口结论）。
  const storedRaw = await fs.readFile(
    path.join(config.paths.projects, `${projectId}.json`),
    'utf8'
  );
  const stored = JSON.parse(storedRaw);
  const papersById = new Map(stored.papers.map((paper) => [paper.id, paper]));
  for (const item of stored.evidence) {
    const paper = papersById.get(item.paperId);
    assert.ok(paper);
    assert.equal(paper.text.slice(item.start, item.end), item.quote);
    assert.equal(item.anchorStatus, 'anchored');
    assert.equal(
      item.quoteHash,
      crypto.createHash('sha256').update(item.quote, 'utf8').digest('hex')
    );
  }
  for (const gap of stored.gaps) {
    assert.ok(gap.evidenceIds.length >= 1);
    assert.ok(
      gap.evidenceIds.every((id) =>
        stored.evidence.some(
          (item) => item.id === id && item.anchorStatus === 'anchored'
        )
      )
    );
  }
  for (const topic of stored.topics) {
    assert.ok(topic.gapIds.length >= 1);
    assert.ok(topic.evidenceIds.length >= 1);
    assert.equal(
      topic.factVsSuggestion.literatureFacts.length,
      topic.evidenceIds.length
    );
  }

  const gaps = await request(`/api/projects/${projectId}/gaps`, {
    cookie: sessionCookie
  });
  assert.equal(gaps.status, 200);
  assert.equal(gaps.json.gaps.length, view.counts.gapCount);
  assert.equal(gaps.json.anchorFailedCount, 0);

  const topics = await request(`/api/projects/${projectId}/topics`, {
    cookie: sessionCookie
  });
  assert.equal(topics.status, 200);
  assert.equal(topics.json.topics.length, view.counts.topicCount);
  assert.ok(
    topics.json.topics.every(
      (topic) => Array.isArray(topic.gapIds) && topic.gapIds.length >= 1
    )
  );

  const markdown = await request(`/api/projects/${projectId}/export.md`, {
    cookie: sessionCookie
  });
  assert.equal(markdown.status, 200);
  assert.match(markdown.headers.get('content-type') || '', /text\/markdown/);
  assert.match(markdown.headers.get('content-disposition') || '', /attachment/i);
  assert.ok(markdown.text.includes('## 证据表'));
  assert.ok(markdown.text.includes('## 研究缺口'));
  assert.ok(markdown.text.includes('## 选题建议'));
  assert.ok(markdown.text.includes('## 已知限制'));

  const jsonExport = await request(`/api/projects/${projectId}/export.json`, {
    cookie: sessionCookie
  });
  assert.equal(jsonExport.status, 200);
  assert.match(jsonExport.headers.get('content-type') || '', /application\/json/);
  const exported = JSON.parse(jsonExport.text);
  assert.equal(exported.schemaVersion, 'm1-export-0.1');
  assert.equal(exported.id, projectId);
  assert.equal(exported.counts.evidenceCount, view.counts.evidenceCount);
  assert.equal(exported.counts.gapCount, view.counts.gapCount);
  assert.equal(exported.counts.topicCount, view.counts.topicCount);
  assert.ok(exported.evidence.every((item) => item.anchorStatus === 'anchored'));
  assert.ok(exported.papers.every((paper) => !('text' in paper)));

  const deleted = await deleteProject(projectId);
  assert.equal(deleted.status, 200);
  await assert.rejects(
    fs.access(path.join(config.paths.projects, `${projectId}.json`))
  );
  await assert.rejects(
    fs.access(path.join(config.paths.uploads, projectId))
  );
});
