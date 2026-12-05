'use strict';

/**
 * LitGap M1 · 集成/API 测试（Test 角色独立编写）
 *
 * 覆盖：健康检查、登录 401/200、错误口令与锁定、Cookie 会话、登出、
 *       项目 CRUD、sample 载入、analyze、gaps/topics、Markdown/JSON 导出、
 *       上传边界与校验、损坏 PDF / 非法 UTF-8、路径穿越、静态文件与直链防护、
 *       超大 body / 超大文件 / 100 篇上限。
 *
 * 服务在同进程内以随机空闲端口启动（port: 0），不会占用 3000/3100。
 * 测试创建的工程在用例内或 after 钩子中删除；不会删除既有项目。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
 *     node --test --test-concurrency=1 tests/api.test.js
 *
 * 注意：同一文件内的用例按注册顺序串行执行；API-18 会触发登录锁定，
 *       因此固定在最后，且只影响本次测试进程。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');

const config = require('../src/config');
const store = require('../src/store');
const serverModule = require('../server');

const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const SAMPLE_COUNT = 6;

let server = null;
let port = 0;
let baseUrl = '';
let sessionCookie = '';
let sampleProjectId = '';
let sampleCounts = null;
let sampleRunId = '';

const createdProjects = new Set();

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

async function uploadFiles(projectId, files) {
  return request(`/api/projects/${projectId}/files`, {
    method: 'POST',
    body: { files },
    cookie: sessionCookie
  });
}

async function deleteProject(projectId) {
  const res = await request(`/api/projects/${projectId}`, {
    method: 'DELETE',
    cookie: sessionCookie
  });
  createdProjects.delete(projectId);
  return res;
}

function storedProjectPath(projectId) {
  return path.join(config.paths.projects, `${projectId}.json`);
}

async function readStoredProject(projectId) {
  const raw = await fs.readFile(storedProjectPath(projectId), 'utf8');
  return JSON.parse(raw);
}

/**
 * 独立核验 AC1 的锚点机制：直接读取 data/projects/<id>.json，
 * 不复用接口返回的 anchorStatus，而是重新执行原文切片比较。
 */
async function assertStoredAnchors(projectId) {
  const stored = await readStoredProject(projectId);
  const papersById = new Map(stored.papers.map((paper) => [paper.id, paper]));
  assert.ok(stored.evidence.length > 0, '样例分析后应至少有一条证据');
  assert.equal(stored.evidence.length, stored.run.evidenceCount);
  assert.equal(
    stored.evidence.filter((item) => item.anchorStatus === 'anchored').length,
    stored.run.anchoredEvidenceCount
  );

  for (const item of stored.evidence) {
    const paper = papersById.get(item.paperId);
    assert.ok(paper, `证据 ${item.id} 的文献不存在`);
    assert.equal(typeof paper.text, 'string');
    assert.equal(
      paper.text.slice(item.start, item.end),
      item.quote,
      `证据 ${item.id} 的 paper.text.slice(start,end) 与 quote 不一致`
    );
    assert.equal(item.anchorStatus, 'anchored');
    assert.equal(
      item.quoteHash,
      crypto.createHash('sha256').update(item.quote, 'utf8').digest('hex')
    );
    assert.ok(Number.isInteger(item.start) && Number.isInteger(item.end));
    assert.ok(item.start >= 0 && item.end > item.start);
    const page = paper.pages.find(
      (candidate) => item.start >= candidate.start && item.start < candidate.end
    );
    assert.ok(page, `证据 ${item.id} 的字符区间不在任何页范围内`);
    assert.equal(item.page, page.number);
  }

  for (const gap of stored.gaps) {
    assert.ok(gap.evidenceIds.length >= 1, `缺口 ${gap.id} 无证据`);
    assert.ok(
      gap.evidenceIds.every((id) =>
        stored.evidence.some(
          (item) => item.id === id && item.anchorStatus === 'anchored'
        )
      ),
      `缺口 ${gap.id} 引用了非 anchored 或不存在的证据`
    );
    assert.equal(gap.evidenceIds.length, gap.evidenceCount);
    assert.equal(gap.paperIds.length, gap.paperCount);
    assert.equal(gap.anchorFailedCount, 0);
    assert.ok(['高', '中', '低'].includes(gap.confidence));
    assert.ok(typeof gap.confidenceReason === 'string' && gap.confidenceReason.length > 0);
    assert.ok(typeof gap.rationale === 'string' && gap.rationale.includes('anchored'));
  }

  for (const topic of stored.topics) {
    assert.ok(topic.gapIds.length >= 1);
    assert.ok(topic.evidenceIds.length >= 1);
    assert.ok(
      topic.evidenceIds.every((id) =>
        stored.evidence.some(
          (item) => item.id === id && item.anchorStatus === 'anchored'
        )
      ),
      `选题 ${topic.id} 引用了非 anchored 或不存在的证据`
    );
    assert.equal(
      topic.factVsSuggestion.literatureFacts.length,
      topic.evidenceIds.length
    );
  }

  return stored;
}

function rawHttp({ method = 'POST', pathname = '/', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: pathname, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  server = await serverModule.start({ host: '127.0.0.1', port: 0 });
  port = server.address().port;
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

test('API-01 健康检查公开、版本/模式可见且不返回密钥', async () => {
  const res = await request('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.service, 'litgap-mvp');
  assert.equal(res.json.version, config.version);
  assert.equal(res.json.llmConfigured, config.llm.configured);
  assert.equal(
    res.json.mode,
    config.llm.configured ? 'llm' : 'deterministic'
  );
  assert.ok(!res.text.includes('LLM_API_KEY='));
  assert.ok(!res.text.includes('sk-'));

  const wrongMethod = await request('/api/health', { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
});

test('API-02 未登录访问受保护 API 一律 401', async () => {
  const probes = [
    ['GET', '/api/projects'],
    ['POST', '/api/projects'],
    ['GET', '/api/projects/any-id'],
    ['DELETE', '/api/projects/any-id'],
    ['POST', '/api/projects/any-id/analyze'],
    ['GET', '/api/projects/any-id/gaps'],
    ['GET', '/api/projects/any-id/topics'],
    ['GET', '/api/projects/any-id/export.md'],
    ['GET', '/api/projects/any-id/export.json'],
    ['POST', '/api/logout'],
    ['GET', '/api/not-a-real-route']
  ];
  for (const [method, pathname] of probes) {
    const res = await request(pathname, { method });
    assert.equal(res.status, 401, `${method} ${pathname} 应返回 401，实际 ${res.status}`);
    assert.equal(res.json.code, 'UNAUTHORIZED');
  }
});

test('API-03 错误口令 401；正确口令 200 并签发 HttpOnly 会话 Cookie', async () => {
  const wrong = await login(`definitely-wrong-${Date.now()}`);
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.code, 'INVALID_PASSWORD');
  assert.equal(wrong.cookie, '');
  assert.equal(typeof wrong.json.details.attemptsRemaining, 'number');

  const ok = await login();
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true);
  assert.ok(ok.cookie.startsWith('litgap_session='));
  const rawSetCookie = getSetCookie(ok).join('\n');
  assert.match(rawSetCookie, /HttpOnly/i);
  assert.match(rawSetCookie, /SameSite=Lax/i);
  sessionCookie = ok.cookie;

  const projects = await request('/api/projects', { cookie: sessionCookie });
  assert.equal(projects.status, 200);
  assert.ok(Array.isArray(projects.json.projects));
});

test('API-04 登录接口方法限制、非法 JSON 与请求体上限', async () => {
  const getLogin = await request('/api/login');
  assert.equal(getLogin.status, 405);

  const malformed = await request('/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json'
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.json.code, 'INVALID_JSON');

  const arrayBody = await request('/api/login', {
    method: 'POST',
    body: [1, 2, 3]
  });
  assert.equal(arrayBody.status, 400);
  assert.equal(arrayBody.json.code, 'INVALID_JSON');

  const tooLarge = await request('/api/login', {
    method: 'POST',
    body: JSON.stringify({ password: 'x'.repeat(70 * 1024) })
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.json.code, 'TOO_LARGE_BODY');
});

test('API-05 项目 CRUD：创建校验、列表、详情、删除与重复删除', async () => {
  const missingName = await request('/api/projects', {
    method: 'POST',
    body: { name: '   ' },
    cookie: sessionCookie
  });
  assert.equal(missingName.status, 400);
  assert.equal(missingName.json.code, 'INVALID_PROJECT_NAME');

  const project = await createProject('[TEST] CRUD 项目', '测试主题');
  assert.equal(project.status, 'created');
  assert.equal(project.name, '[TEST] CRUD 项目');
  assert.equal(project.counts.paperCount, 0);
  assert.match(project.id, /^[a-zA-Z0-9_-]{1,100}$/);

  const list = await request('/api/projects', { cookie: sessionCookie });
  assert.equal(list.status, 200);
  assert.ok(list.json.projects.some((item) => item.id === project.id));

  const detail = await request(`/api/projects/${project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.id, project.id);
  assert.equal(detail.json.name, '[TEST] CRUD 项目');

  const del = await deleteProject(project.id);
  assert.equal(del.status, 200);
  assert.equal(del.json.ok, true);

  const gone = await request(`/api/projects/${project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(gone.status, 404);
  assert.equal(gone.json.code, 'PROJECT_NOT_FOUND');

  const delAgain = await request(`/api/projects/${project.id}`, {
    method: 'DELETE',
    cookie: sessionCookie
  });
  assert.equal(delAgain.status, 404);
});

test('API-06 API 路径穿越与非法项目 ID 不泄露文件', async () => {
  const probes = [
    '/api/projects/..%2F..%2Fpackage.json',
    '/api/projects/%2e%2e%2fserver.js',
    '/api/projects/%2e%2e%5cserver.js',
    '/api/projects/bad!id'
  ];
  for (const probe of probes) {
    const res = await request(probe, { cookie: sessionCookie });
    assert.ok(
      [400, 404].includes(res.status),
      `${probe} 应被拒绝，实际 ${res.status}`
    );
    assert.ok(!res.text.includes('"dependencies"'));
    assert.ok(!res.text.includes('createServer'));
  }
});

test('API-07 载入 6 篇 sample：数量、来源与幂等', async () => {
  const project = await createProject('[TEST] sample 幂等');
  const first = await request(`/api/projects/${project.id}/sample`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(first.status, 200);
  assert.equal(first.json.added, SAMPLE_COUNT);
  assert.equal(first.json.skipped, 0);
  assert.equal(first.json.project.papers.length, SAMPLE_COUNT);
  assert.ok(
    first.json.papers.every(
      (paper) => paper.source === 'sample' && paper.parseStatus === 'pending'
    )
  );

  const second = await request(`/api/projects/${project.id}/sample`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(second.status, 200);
  assert.equal(second.json.added, 0);
  assert.equal(second.json.skipped, SAMPLE_COUNT);
  assert.equal(second.json.project.papers.length, SAMPLE_COUNT);

  const detail = await request(`/api/projects/${project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(detail.json.counts.paperCount, SAMPLE_COUNT);
  sampleProjectId = project.id;
});

test('API-08 空项目分析返回 422 NO_PAPERS 且不破坏项目', async () => {
  const project = await createProject('[TEST] 空项目分析');
  const res = await request(`/api/projects/${project.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(res.status, 422);
  assert.equal(res.json.code, 'NO_PAPERS');

  const detail = await request(`/api/projects/${project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.status, 'created');
  assert.equal(detail.json.counts.paperCount, 0);
  await deleteProject(project.id);
});

test('API-09 6 篇 sample 分析：计数、锚点复核、缺口/选题不变量', async () => {
  assert.ok(sampleProjectId, '依赖 API-07 创建的 sample 项目');
  const res = await request(`/api/projects/${sampleProjectId}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(res.status, 200, res.text);
  const view = res.json;

  assert.equal(view.status, 'analyzed');
  assert.equal(view.counts.paperCount, SAMPLE_COUNT);
  assert.equal(view.counts.parsedPaperCount, SAMPLE_COUNT);
  assert.ok(view.counts.evidenceCount >= 6, 'sample 应抽取到多条证据');
  assert.equal(view.counts.anchorFailedCount, 0);
  assert.equal(
    view.counts.anchoredEvidenceCount,
    view.counts.evidenceCount
  );
  assert.ok(view.counts.gapCount >= 1);
  assert.ok(view.counts.topicCount >= view.counts.gapCount);

  assert.equal(view.run.paperCount, SAMPLE_COUNT);
  assert.equal(view.run.parsedPaperCount, SAMPLE_COUNT);
  assert.equal(view.run.failedPaperCount, 0);
  assert.equal(view.run.evidenceCount, view.counts.evidenceCount);
  assert.equal(
    view.run.anchoredEvidenceCount,
    view.counts.evidenceCount
  );
  assert.equal(view.run.gapCount, view.counts.gapCount);
  assert.equal(view.run.topicCount, view.counts.topicCount);
  assert.ok(Number.isFinite(view.run.durationMs) && view.run.durationMs >= 0);
  assert.ok(Array.isArray(view.run.errors));
  assert.ok(Array.isArray(view.run.warnings));
  if (!config.llm.configured) {
    assert.equal(view.run.mode, 'deterministic');
    assert.equal(view.run.llm.used, false);
  }

  for (const item of view.evidence) {
    assert.equal(item.anchorStatus, 'anchored');
    assert.ok(Number.isInteger(item.page) && item.page >= 1);
    assert.ok(Number.isInteger(item.start) && Number.isInteger(item.end));
    assert.ok(item.start < item.end);
    assert.ok(item.quote.length > 0);
  }

  const stored = await assertStoredAnchors(sampleProjectId);
  assert.equal(stored.papers.length, SAMPLE_COUNT);
  assert.ok(stored.papers.every((paper) => paper.parseStatus === 'parsed'));

  sampleCounts = view.counts;
  sampleRunId = view.run.id;
  console.log(
    `# RESULT sample evidence=${view.counts.evidenceCount} anchored=${view.counts.anchoredEvidenceCount} gaps=${view.counts.gapCount} topics=${view.counts.topicCount} runDurationMs=${view.run.durationMs}`
  );
});

test('API-10 gaps/topics 接口：证据快照、选题证据映射与事实/建议标注', async () => {
  assert.ok(sampleCounts, '依赖 API-09 的分析结果');

  const gapsRes = await request(`/api/projects/${sampleProjectId}/gaps`, {
    cookie: sessionCookie
  });
  assert.equal(gapsRes.status, 200);
  assert.ok(Array.isArray(gapsRes.json.gaps));
  assert.equal(gapsRes.json.gaps.length, sampleCounts.gapCount);
  assert.equal(gapsRes.json.anchorFailedCount, 0);
  assert.ok(gapsRes.json.run);
  for (const gap of gapsRes.json.gaps) {
    assert.ok(gap.evidence.length >= 1);
    assert.equal(gap.evidence.length, gap.evidenceIds.length);
    for (const item of gap.evidence) {
      assert.equal(item.anchorStatus, 'anchored');
      assert.ok(item.quote.length > 0);
      assert.ok(item.paperName);
    }
    assert.ok(typeof gap.confidenceReason === 'string');
  }

  const topicsRes = await request(`/api/projects/${sampleProjectId}/topics`, {
    cookie: sessionCookie
  });
  assert.equal(topicsRes.status, 200);
  assert.ok(Array.isArray(topicsRes.json.topics));
  assert.equal(topicsRes.json.topics.length, sampleCounts.topicCount);
  for (const topic of topicsRes.json.topics) {
    assert.ok(topic.gapIds.length >= 1);
    assert.ok(topic.evidenceIds.length >= 1);
    assert.equal(topic.evidence.length, topic.evidenceIds.length);
    assert.ok(topic.evidence.every((item) => item.anchorStatus === 'anchored'));
    assert.ok(['primary', 'verification'].includes(topic.variant));
    const facts = topic.factVsSuggestion.literatureFacts;
    assert.equal(facts.length, topic.evidenceIds.length);
    assert.ok(facts.every((fact) => fact.label === '文献事实'));
    assert.equal(topic.factVsSuggestion.fieldLabels.title, '研究建议');
    assert.equal(topic.factVsSuggestion.fieldLabels.keyRefs, '文献事实');
    assert.ok(Array.isArray(topic.keyRefs));
    assert.ok(Array.isArray(topic.keyRefPapers));
  }
});

test('API-11 导出：未分析 409；Markdown/JSON 与项目一致且不含全文', async () => {
  const fresh = await createProject('[TEST] 导出未分析');
  const mdNotReady = await request(`/api/projects/${fresh.id}/export.md`, {
    cookie: sessionCookie
  });
  assert.equal(mdNotReady.status, 409);
  assert.equal(mdNotReady.json.code, 'NOT_ANALYZED');
  const jsonNotReady = await request(`/api/projects/${fresh.id}/export.json`, {
    cookie: sessionCookie
  });
  assert.equal(jsonNotReady.status, 409);
  assert.equal(jsonNotReady.json.code, 'NOT_ANALYZED');
  await deleteProject(fresh.id);

  const md = await request(`/api/projects/${sampleProjectId}/export.md`, {
    cookie: sessionCookie
  });
  assert.equal(md.status, 200);
  assert.match(md.headers.get('content-type') || '', /text\/markdown/);
  assert.match(md.headers.get('content-disposition') || '', /attachment/i);
  assert.ok(md.text.includes('## 证据表'));
  assert.ok(md.text.includes('## 研究缺口'));
  assert.ok(md.text.includes('## 选题建议'));
  assert.ok(md.text.includes('## 已知限制'));
  assert.ok(md.text.includes('paper.text.slice(start, end) === quote'));

  const gapsRes = await request(`/api/projects/${sampleProjectId}/gaps`, {
    cookie: sessionCookie
  });
  const firstGapEvidence = gapsRes.json.gaps[0].evidence[0];
  const normalizedMd = md.text.replace(/\s+/g, ' ');
  assert.ok(normalizedMd.includes(firstGapEvidence.id));
  assert.ok(
    normalizedMd.includes(firstGapEvidence.quote.replace(/\s+/g, ' ')),
    'Markdown 证据原句与接口证据不一致'
  );

  const json = await request(`/api/projects/${sampleProjectId}/export.json`, {
    cookie: sessionCookie
  });
  assert.equal(json.status, 200);
  assert.match(json.headers.get('content-type') || '', /application\/json/);
  assert.match(json.headers.get('content-disposition') || '', /attachment/i);
  const exported = JSON.parse(json.text);
  assert.equal(exported.schemaVersion, 'm1-export-0.1');
  assert.ok(exported.disclosure.includes('未做引文扩展'));
  assert.equal(exported.id, sampleProjectId);
  assert.equal(exported.counts.paperCount, SAMPLE_COUNT);
  assert.equal(exported.counts.gapCount, sampleCounts.gapCount);
  assert.equal(exported.counts.topicCount, sampleCounts.topicCount);
  assert.equal(exported.evidence.length, sampleCounts.evidenceCount);
  assert.ok(exported.evidence.every((item) => item.anchorStatus === 'anchored'));
  assert.equal(exported.gaps[0].evidence.length, exported.gaps[0].evidenceIds.length);
  for (const paper of exported.papers) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(paper, 'text'),
      false,
      '导出 JSON 不应包含文献全文 text 字段'
    );
  }
});

test('API-12 重复分析更新 run；新增上传会标记结果过期并可重新分析', async () => {
  const again = await request(`/api/projects/${sampleProjectId}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(again.status, 200);
  assert.notEqual(again.json.run.id, sampleRunId);
  assert.equal(again.json.counts.gapCount, sampleCounts.gapCount);

  const upload = await uploadFiles(sampleProjectId, [{
    name: 'extra-note.txt',
    data: b64('However, this extra note reports an inconsistent result.')
  }]);
  assert.equal(upload.status, 201);
  assert.equal(upload.json.added, 1);
  assert.equal(upload.json.project.resultsStale, true);
  assert.equal(upload.json.project.status, 'created');
  assert.equal(upload.json.project.papers.length, SAMPLE_COUNT + 1);

  const oldGaps = await request(`/api/projects/${sampleProjectId}/gaps`, {
    cookie: sessionCookie
  });
  assert.equal(oldGaps.json.gaps.length, sampleCounts.gapCount);

  const reanalyzed = await request(`/api/projects/${sampleProjectId}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(reanalyzed.status, 200, reanalyzed.text);
  assert.equal(reanalyzed.json.status, 'analyzed');
  assert.equal(reanalyzed.json.counts.paperCount, SAMPLE_COUNT + 1);
  assert.equal(reanalyzed.json.counts.parsedPaperCount, SAMPLE_COUNT + 1);
  assert.equal(reanalyzed.json.resultsStale, false);
  assert.ok(reanalyzed.json.counts.evidenceCount >= sampleCounts.evidenceCount);
  assert.ok(reanalyzed.json.counts.gapCount >= 1);

  const del = await deleteProject(sampleProjectId);
  assert.equal(del.status, 200);
});

test('API-13 上传 TXT/MD 后分析：证据抽取与锚点可回指', async () => {
  const project = await createProject('[TEST] 上传 txt md');
  const txt = [
    'We introduce a new retrieval method.',
    'However, the evaluation is limited to a single benchmark.',
    'Future work should test multilingual evidence.'
  ].join(' ');
  const md = [
    '# Notes',
    '',
    '## Limitations',
    '',
    'Our pilot lacks real-world deployment evidence.'
  ].join('\n');

  const upload = await uploadFiles(project.id, [
    { name: 'upload-note.txt', data: b64(txt) },
    { name: 'upload-note.md', data: b64(md) }
  ]);
  assert.equal(upload.status, 201);
  assert.equal(upload.json.added, 2);
  const types = new Map(upload.json.papers.map((paper) => [paper.name, paper.type]));
  assert.equal(types.get('upload-note.txt'), 'txt');
  assert.equal(types.get('upload-note.md'), 'md');

  const analyzed = await request(`/api/projects/${project.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(analyzed.status, 200, analyzed.text);
  assert.equal(analyzed.json.counts.paperCount, 2);
  assert.equal(analyzed.json.counts.parsedPaperCount, 2);
  assert.equal(analyzed.json.counts.anchorFailedCount, 0);
  assert.ok(analyzed.json.counts.evidenceCount >= 2);
  assert.ok(analyzed.json.counts.gapCount >= 1);
  assert.ok(analyzed.json.counts.topicCount >= 1);

  const stored = await assertStoredAnchors(project.id);
  assert.ok(
    stored.papers.some((paper) => paper.name === 'upload-note.txt' && paper.pageCount === 1)
  );
  assert.ok(
    stored.papers.some((paper) => paper.name === 'upload-note.md' && paper.pageCount === 1)
  );
  await deleteProject(project.id);
});

test('API-14 上传校验：类型、base64、空文件、伪 PDF、二进制与文件名穿越', async () => {
  const project = await createProject('[TEST] 上传校验');
  const fileCases = [
    {
      files: [{ name: 'bad.docx', data: b64('hello') }],
      status: 415,
      code: 'UNSUPPORTED_FILE_TYPE'
    },
    {
      files: [{ name: 'bad.txt', data: '!!!!not-base64' }],
      status: 400,
      code: 'INVALID_BASE64'
    },
    {
      files: [{ name: 'empty.txt', data: '' }],
      status: 400,
      code: 'INVALID_BASE64'
    },
    {
      files: [{ name: 'fake.pdf', data: b64('not a pdf') }],
      status: 415,
      code: 'INVALID_PDF_FILE'
    },
    {
      files: [{ name: 'binary.txt', data: Buffer.from([0x48, 0x00, 0x49]).toString('base64') }],
      status: 415,
      code: 'NOT_TEXT_FILE'
    }
  ];

  for (const item of fileCases) {
    const actual = await uploadFiles(project.id, item.files);
    assert.equal(actual.status, item.status, `上传用例 ${item.code}: ${actual.text}`);
    assert.equal(actual.json.code, item.code);
  }

  const emptyBody = await request(`/api/projects/${project.id}/files`, {
    method: 'POST',
    body: {},
    cookie: sessionCookie
  });
  assert.equal(emptyBody.status, 400);
  assert.equal(emptyBody.json.code, 'INVALID_FILE_NAME');

  const traversal = await uploadFiles(project.id, [{
    name: '../../evil.txt',
    data: b64('However, the limitation remains for real-world deployment.')
  }]);
  assert.equal(traversal.status, 201);
  assert.equal(traversal.json.papers[0].name, 'evil.txt');

  const uploadDir = path.join(config.paths.uploads, project.id);
  const storedFiles = await fs.readdir(uploadDir);
  assert.ok(storedFiles.length >= 1);
  assert.ok(
    storedFiles.every((name) => /^[a-zA-Z0-9-]+\.txt$/.test(name)),
    `上传目录出现异常文件名：${storedFiles.join(', ')}`
  );
  await assert.rejects(fs.access(path.join(config.paths.data, 'evil.txt')));

  // M1 已知限制：重复文件名不做去重，同一文件上传两次会生成两条文献记录。
  const duplicateContent = b64(
    'However, the duplicate upload creates a second paper record.'
  );
  const duplicate = await uploadFiles(project.id, [
    { name: 'duplicate.txt', data: duplicateContent },
    { name: 'duplicate.txt', data: duplicateContent }
  ]);
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.json.added, 2);
  assert.equal(duplicate.json.papers.length, 2);
  assert.ok(duplicate.json.papers.every((paper) => paper.name === 'duplicate.txt'));

  await deleteProject(project.id);
});

test('API-15 损坏 PDF 与非法 UTF-8：明确失败、失败隔离、其余文献继续', async () => {
  const pdfProject = await createProject('[TEST] 损坏 PDF');
  const corruptPdf = Buffer.from('%PDF-1.4\nthis is not a real pdf body\n%%EOF', 'utf8');
  const upload = await uploadFiles(pdfProject.id, [{
    name: 'corrupt.pdf',
    data: corruptPdf.toString('base64')
  }]);
  assert.equal(upload.status, 201);

  const failed = await request(`/api/projects/${pdfProject.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(failed.status, 422);
  assert.equal(failed.json.code, 'NO_PARSEABLE_PAPERS');

  const failedDetail = await request(`/api/projects/${pdfProject.id}`, {
    cookie: sessionCookie
  });
  assert.equal(failedDetail.json.status, 'error');
  assert.equal(failedDetail.json.papers[0].parseStatus, 'failed');
  assert.ok(failedDetail.json.papers[0].parseError);
  const failedPaperId = failedDetail.json.papers[0].id;

  const sample = await request(`/api/projects/${pdfProject.id}/sample`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(sample.status, 200);
  assert.equal(sample.json.added, SAMPLE_COUNT);

  const partial = await request(`/api/projects/${pdfProject.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(partial.status, 200, partial.text);
  assert.equal(partial.json.counts.paperCount, SAMPLE_COUNT + 1);
  assert.equal(partial.json.counts.parsedPaperCount, SAMPLE_COUNT);
  assert.equal(partial.json.run.failedPaperCount, 1);
  assert.ok(
    partial.json.run.warnings.some((warning) => warning.includes('解析失败'))
  );
  assert.ok(partial.json.counts.gapCount >= 1);

  const stored = await assertStoredAnchors(pdfProject.id);
  assert.ok(!stored.evidence.some((item) => item.paperId === failedPaperId));
  await deleteProject(pdfProject.id);

  const utf8Project = await createProject('[TEST] 非法 UTF-8');
  const invalidUtf8 = Buffer.from([0x48, 0x69, 0x2c, 0xc3, 0x28, 0x2e]);
  const uploadUtf8 = await uploadFiles(utf8Project.id, [{
    name: 'bad-utf8.txt',
    data: invalidUtf8.toString('base64')
  }]);
  assert.equal(uploadUtf8.status, 201);

  const badUtf8 = await request(`/api/projects/${utf8Project.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(badUtf8.status, 422);
  assert.equal(badUtf8.json.code, 'NO_PARSEABLE_PAPERS');
  const utf8Detail = await request(`/api/projects/${utf8Project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(utf8Detail.json.papers[0].parseStatus, 'failed');
  assert.match(utf8Detail.json.papers[0].parseError, /UTF-8/i);
  await deleteProject(utf8Project.id);
});

test('API-16 静态文件白名单、安全响应头与数据文件直链防护', async () => {
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') || '', /text\/html/);
  assert.match(home.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(home.text.includes('<html'));

  const app = await request('/app.js');
  assert.equal(app.status, 200);
  assert.match(app.headers.get('content-type') || '', /javascript/);
  const styles = await request('/styles.css');
  assert.equal(styles.status, 200);

  const missing = await request('/does-not-exist');
  assert.equal(missing.status, 404);
  assert.match(missing.text, /Not Found/);

  const project = await createProject('[TEST] 静态防护');
  const directProject = await request(`/data/projects/${project.id}.json`);
  assert.equal(directProject.status, 404);
  assert.ok(!directProject.text.includes('"papers"'));

  const directUpload = await request('/uploads/%2e%2e%2fdata%2fprojects%2fx.json');
  assert.equal(directUpload.status, 404);

  const traversalStatic = await request('/%2e%2e%2fserver.js');
  assert.equal(traversalStatic.status, 404);
  assert.ok(!traversalStatic.text.includes('createServer'));

  const head = await fetch(baseUrl + '/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  await deleteProject(project.id);
});

test('API-17 请求体上限、单文件 30MB 上限与单项目 100 篇上限', { timeout: 180000 }, async () => {
  const project = await createProject('[TEST] 边界限制');

  // 声明 Content-Length 超过 48MB（不实际发送 body），服务应在读取前拒绝。
  const raw = await rawHttp({
    method: 'POST',
    pathname: `/api/projects/${project.id}/files`,
    headers: {
      'Content-Length': String(49 * 1024 * 1024),
      'Content-Type': 'application/json',
      Cookie: sessionCookie
    }
  });
  assert.equal(raw.status, 413, `raw body 上限响应：${raw.text}`);
  assert.equal(raw.json && raw.json.code, 'TOO_LARGE_BODY');

  // 单文件 30MB + 1KB，超过单文件上限（base64 后约 42MB，仍低于 body 上限）。
  const big = Buffer.alloc(30 * 1024 * 1024 + 1024, 0x61);
  const bigRes = await uploadFiles(project.id, [{
    name: 'big.txt',
    data: big.toString('base64')
  }]);
  assert.equal(bigRes.status, 413, `超大文件响应：${bigRes.text.slice(0, 200)}`);
  assert.equal(bigRes.json.code, 'FILE_TOO_LARGE');

  const tooManyFiles = Array.from({ length: 101 }, (_, index) => ({
    name: `tiny-${index}.txt`,
    data: b64('However, a minor limitation.')
  }));
  const tooMany = await uploadFiles(project.id, tooManyFiles);
  assert.equal(tooMany.status, 422);
  assert.equal(tooMany.json.code, 'TOO_MANY_PAPERS');

  const detail = await request(`/api/projects/${project.id}`, {
    cookie: sessionCookie
  });
  assert.equal(detail.json.counts.paperCount, 0, '失败的上传不应留下文献记录');
  await deleteProject(project.id);
});

test('API-19 登出后旧会话失效，其他会话不受影响', async () => {
  const another = await login();
  assert.equal(another.status, 200);
  assert.ok(another.cookie);

  const logout = await request('/api/logout', {
    method: 'POST',
    cookie: another.cookie
  });
  assert.equal(logout.status, 200);
  assert.equal(logout.json.ok, true);

  const afterLogout = await request('/api/projects', {
    cookie: another.cookie
  });
  assert.equal(afterLogout.status, 401);
  assert.equal(afterLogout.json.code, 'UNAUTHORIZED');

  const mainSession = await request('/api/projects', {
    cookie: sessionCookie
  });
  assert.equal(mainSession.status, 200);
});

test('API-20 已登录下的 404/405 路由行为', async () => {
  const unknown = await request('/api/not-real', { cookie: sessionCookie });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.code, 'NOT_FOUND');

  const putCollection = await request('/api/projects', {
    method: 'PUT',
    cookie: sessionCookie
  });
  assert.equal(putCollection.status, 405);

  const postGaps = await request('/api/projects/missing-project/gaps', {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(postGaps.status, 405);

  const getFiles = await request('/api/projects/missing-project/files', {
    cookie: sessionCookie
  });
  assert.equal(getFiles.status, 405);

  const deleteExport = await request('/api/projects/missing-project/export.md', {
    method: 'DELETE',
    cookie: sessionCookie
  });
  assert.equal(deleteExport.status, 405);
});

test('API-18 连续错误口令触发锁定：401 → 429，且已有会话仍有效', async () => {
  let locked = null;
  for (let i = 0; i < 8; i += 1) {
    const res = await login(`wrong-${i}-${Date.now()}`);
    if (res.status === 429) {
      locked = res;
      break;
    }
    assert.equal(res.status, 401, `第 ${i + 1} 次错误口令应 401，实际 ${res.status}`);
    assert.equal(res.json.code, 'INVALID_PASSWORD');
  }
  assert.ok(locked, '连续错误口令后未触发 429 锁定');
  assert.equal(locked.json.code, 'LOGIN_LOCKED');
  assert.ok(Number(locked.json.details.retryAfterSeconds) > 0);
  assert.ok(locked.headers.get('retry-after'));

  const correctWhileLocked = await login();
  assert.equal(correctWhileLocked.status, 429);
  assert.equal(correctWhileLocked.json.code, 'LOGIN_LOCKED');

  const existingSession = await request('/api/projects', {
    cookie: sessionCookie
  });
  assert.equal(existingSession.status, 200);
});
