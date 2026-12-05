'use strict';

/**
 * LitGap M1 · 真实文本 PDF 回归测试（Test 角色独立编写）
 *
 * 使用仓库内真实文本型 PDF fixture（tests/fixtures/sample-paper.pdf），
 * 走上传 → analyze 全链路，验证：
 * - PDF 上传成功且 parseStatus=parsed、pageCount≥1；
 * - 至少 1 条该 PDF 的 evidence 且 anchorStatus=anchored；
 * - 至少 1 个缺口、至少 1 个选题且选题含 evidenceIds；
 * - 项目 JSON 中 paper.text.slice(start,end) === quote 与 paperName 落盘一致。
 *
 * 本用例不使用假 PDF/损坏 PDF 替代。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
 *     node --test --test-concurrency=1 tests/pdf.test.js
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const config = require('../src/config');
const store = require('../src/store');
const serverModule = require('../server');

const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'sample-paper.pdf');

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
    body: { name, topic: 'text pdf fixture' },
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

test('PDF-01 真实文本 PDF：上传、解析、锚点证据、缺口、选题、证据映射', { timeout: 120000 }, async () => {
  const fixture = await fs.readFile(FIXTURE_PATH);
  assert.ok(fixture.length > 1000, 'PDF fixture 过小，可能不是真实 PDF');
  assert.equal(
    fixture.subarray(0, 5).toString('latin1'),
    '%PDF-',
    'fixture 缺少 PDF 文件头'
  );

  const loginResult = await login();
  assert.equal(loginResult.status, 200, loginResult.text);
  sessionCookie = loginResult.cookie;

  const project = await createProject('[TEST] PDF-01 真实文本 PDF');
  const upload = await request(`/api/projects/${project.id}/files`, {
    method: 'POST',
    body: {
      files: [{
        name: 'sample-paper.pdf',
        data: fixture.toString('base64')
      }]
    },
    cookie: sessionCookie
  });
  assert.equal(upload.status, 201, upload.text);
  assert.equal(upload.json.added, 1);
  const uploadedPaper = upload.json.papers[0];
  assert.equal(uploadedPaper.type, 'pdf');
  assert.equal(uploadedPaper.name, 'sample-paper.pdf');
  assert.equal(uploadedPaper.parseStatus, 'pending');

  const analyzed = await request(`/api/projects/${project.id}/analyze`, {
    method: 'POST',
    cookie: sessionCookie
  });
  assert.equal(analyzed.status, 200, analyzed.text);
  const view = analyzed.json;

  assert.equal(view.status, 'analyzed');
  assert.equal(view.counts.paperCount, 1);
  assert.equal(view.counts.parsedPaperCount, 1);
  assert.equal(view.run.failedPaperCount, 0);
  assert.equal(view.counts.anchorFailedCount, 0);

  const paper = view.papers.find((item) => item.id === uploadedPaper.id);
  assert.ok(paper, '分析结果中找不到上传的 PDF');
  assert.equal(paper.parseStatus, 'parsed');
  assert.ok(paper.pageCount >= 1, `PDF 页数应为 ≥1，实际 ${paper.pageCount}`);
  assert.ok(paper.textLength > 0, 'PDF 解析文本长度应为正数');

  const pdfEvidence = view.evidence.filter(
    (item) => item.paperId === uploadedPaper.id
  );
  assert.ok(pdfEvidence.length >= 1, '该 PDF 应至少抽取到 1 条证据');
  assert.ok(
    pdfEvidence.every((item) => item.anchorStatus === 'anchored'),
    '该 PDF 的证据应全部 anchored'
  );

  assert.ok(view.counts.gapCount >= 1, '应至少生成 1 个缺口');
  assert.ok(view.counts.topicCount >= 1, '应至少生成 1 个选题');
  for (const gap of view.gaps) {
    assert.ok(gap.evidenceIds.length >= 1);
    assert.ok(
      gap.evidenceIds.every((id) =>
        view.evidence.some(
          (item) => item.id === id && item.anchorStatus === 'anchored'
        )
      )
    );
  }
  for (const topic of view.topics) {
    assert.ok(topic.gapIds.length >= 1);
    assert.ok(topic.evidenceIds.length >= 1, '每个选题必须含 evidenceIds');
  }

  // 直接读项目 JSON，重新执行锚点校验，不依赖接口的 anchorStatus 结论。
  const storedPath = path.join(config.paths.projects, `${project.id}.json`);
  const stored = JSON.parse(await fs.readFile(storedPath, 'utf8'));
  const storedPaper = stored.papers.find((item) => item.id === uploadedPaper.id);
  assert.ok(storedPaper);
  assert.equal(storedPaper.parseStatus, 'parsed');
  assert.ok(storedPaper.pages.length >= 1);
  const storedEvidence = stored.evidence.filter(
    (item) => item.paperId === uploadedPaper.id
  );
  assert.ok(storedEvidence.length >= 1);
  for (const item of storedEvidence) {
    assert.equal(
      storedPaper.text.slice(item.start, item.end),
      item.quote,
      `PDF 证据 ${item.id} 的 slice 与 quote 不一致`
    );
    assert.equal(item.anchorStatus, 'anchored');
    assert.equal(item.paperName, storedPaper.name);
    assert.equal(
      item.quoteHash,
      crypto.createHash('sha256').update(item.quote, 'utf8').digest('hex')
    );
    const page = storedPaper.pages.find(
      (candidate) => item.start >= candidate.start && item.start < candidate.end
    );
    assert.ok(page, `PDF 证据 ${item.id} 的偏移不在任何页范围内`);
    assert.equal(item.page, page.number);
  }

  const deleted = await deleteProject(project.id);
  assert.equal(deleted.status, 200);
});
