'use strict';

/**
 * LitGap M1 · 性能记录测试（Test 角色独立编写）
 *
 * 构造 6 / 20 / 50 篇重复 sample 文本（重复上传不做去重，见 README 已知限制），
 * 记录上传耗时与分析耗时（run.durationMs 与客户端墙钟）。
 *
 * 本测试只记录 6/20/50 篇的实际耗时，不宣称满足 AC6 的 15 分钟目标，
 * 也不替代 50 篇真实 PDF、参考机、冷缓存条件下的 3 次中位数测量。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo PERF_PORT=3102 \
 *     node --test --test-concurrency=1 tests/perf.test.js
 *
 * 建议单独运行本文件，避免与 e2e/api 并行导致计时失真。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');

const store = require('../src/store');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PERF_PORT || 3102);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const PAPER_COUNTS = [6, 20, 50];

let child = null;
let childLogs = '';
let sessionCookie = '';
let sampleBuffers = [];
const createdProjects = new Set();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  const sampleDir = path.join(PROJECT_ROOT, 'sample');
  const sampleNames = (await fs.readdir(sampleDir))
    .filter((name) => /\.txt$/i.test(name))
    .sort();
  assert.ok(sampleNames.length >= 6, 'sample/ 至少应有 6 篇 txt');
  sampleBuffers = await Promise.all(
    sampleNames.map((name) => fs.readFile(path.join(sampleDir, name)))
  );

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
      // 等待端口监听。
    }
    await delay(250);
  }
  assert.ok(
    healthy,
    `性能测试服务未能在 ${BASE_URL} 启动。子进程输出：\n${childLogs}`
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

test('PERF-01 记录 6 / 20 / 50 篇 sample 的上传与分析耗时', { timeout: 600000 }, async () => {
  const loginResult = await login();
  assert.equal(loginResult.status, 200, loginResult.text);
  sessionCookie = loginResult.cookie;

  for (const paperCount of PAPER_COUNTS) {
    const project = await createProject(`[TEST] 性能 ${paperCount} 篇`);
    const files = [];
    for (let index = 0; index < paperCount; index += 1) {
      const buffer = sampleBuffers[index % sampleBuffers.length];
      files.push({
        name: `perf-${paperCount}-${String(index + 1).padStart(3, '0')}.txt`,
        data: buffer.toString('base64')
      });
    }

    const uploadStart = Date.now();
    const upload = await request(`/api/projects/${project.id}/files`, {
      method: 'POST',
      body: { files },
      cookie: sessionCookie
    });
    const uploadWallMs = Date.now() - uploadStart;
    assert.equal(upload.status, 201, upload.text);
    assert.equal(upload.json.added, paperCount);

    const analyzeStart = Date.now();
    const analyzed = await request(`/api/projects/${project.id}/analyze`, {
      method: 'POST',
      cookie: sessionCookie
    });
    const analyzeWallMs = Date.now() - analyzeStart;
    assert.equal(analyzed.status, 200, analyzed.text);
    const view = analyzed.json;
    assert.equal(view.counts.paperCount, paperCount);
    assert.equal(view.counts.parsedPaperCount, paperCount);
    assert.ok(view.counts.evidenceCount > 0);
    assert.equal(view.counts.anchorFailedCount, 0);
    assert.equal(view.counts.anchoredEvidenceCount, view.counts.evidenceCount);
    assert.ok(view.counts.gapCount > 0);
    assert.ok(view.counts.topicCount > 0);

    console.log(
      `# PERF papers=${paperCount} uploadWallMs=${uploadWallMs} analyzeWallMs=${analyzeWallMs} runDurationMs=${view.run.durationMs} evidence=${view.counts.evidenceCount} gaps=${view.counts.gapCount} topics=${view.counts.topicCount}`
    );

    const deleted = await deleteProject(project.id);
    assert.equal(deleted.status, 200);
  }
});
