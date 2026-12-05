'use strict';

/**
 * LitGap M1 · 改密与会话回归测试（Test 角色独立编写）
 *
 * 覆盖 POST /api/password：
 * - 未登录 401；已登录 GET 405；
 * - 错误 currentPassword → 401，现有会话不被清除；
 * - 新口令 3 字符 → 400，现有会话不被清除；
 * - 正确改密 → 200 + 清除 Cookie；A/B 两个会话均失效；
 * - 旧口令登录 401，新口令登录 200 并可访问受保护 API。
 *
 * 本文件独立进程运行（同进程随机端口），改密只影响本测试进程，不污染 api.test.js。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo \
 *     node --test --test-concurrency=1 tests/password.test.js
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const serverModule = require('../server');

const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const NEW_PASSWORD = 'new-demo-pass-2026';

let server = null;
let baseUrl = '';
let cookieA = '';
let cookieB = '';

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

async function login(password) {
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

async function projectsWith(cookie) {
  return request('/api/projects', { cookie });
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
});

test('PW-01 改密接口需要会话；未登录 401，登录后 GET 405', async () => {
  const unauth = await request('/api/password', {
    method: 'POST',
    body: { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD }
  });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.json.code, 'UNAUTHORIZED');

  const first = await login(TEST_PASSWORD);
  assert.equal(first.status, 200, first.text);
  const second = await login(TEST_PASSWORD);
  assert.equal(second.status, 200, second.text);
  assert.ok(first.cookie.startsWith('litgap_session='));
  assert.ok(second.cookie.startsWith('litgap_session='));
  assert.notEqual(first.cookie, second.cookie);
  cookieA = first.cookie;
  cookieB = second.cookie;

  assert.equal((await projectsWith(cookieA)).status, 200);
  assert.equal((await projectsWith(cookieB)).status, 200);

  const wrongMethod = await request('/api/password', { cookie: cookieA });
  assert.equal(wrongMethod.status, 405);
});

test('PW-02 错误 currentPassword：401 且 A/B 会话仍有效', async () => {
  const res = await request('/api/password', {
    method: 'POST',
    body: { currentPassword: 'definitely-wrong-current', newPassword: NEW_PASSWORD },
    cookie: cookieA
  });
  assert.equal(res.status, 401);
  assert.equal(res.json.code, 'INVALID_PASSWORD');

  assert.equal((await projectsWith(cookieA)).status, 200);
  assert.equal((await projectsWith(cookieB)).status, 200);
});

test('PW-03 新口令 3 字符：400 且 A/B 会话仍有效', async () => {
  const res = await request('/api/password', {
    method: 'POST',
    body: { currentPassword: TEST_PASSWORD, newPassword: 'abc' },
    cookie: cookieA
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'NEW_PASSWORD_TOO_SHORT');

  assert.equal((await projectsWith(cookieA)).status, 200);
  assert.equal((await projectsWith(cookieB)).status, 200);
});

test('PW-04 正确改密：200 + 清除 Cookie；A/B 失效；旧口令 401、新口令 200', async () => {
  const res = await request('/api/password', {
    method: 'POST',
    body: { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD },
    cookie: cookieA
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);

  const cleared = getSetCookie(res);
  assert.ok(
    cleared.some(
      (item) => item.startsWith('litgap_session=;') && /Max-Age=0/i.test(item)
    ),
    `改密成功响应应清除会话 Cookie，实际 Set-Cookie：${cleared.join(' | ')}`
  );

  const afterA = await projectsWith(cookieA);
  const afterB = await projectsWith(cookieB);
  assert.equal(afterA.status, 401);
  assert.equal(afterA.json.code, 'UNAUTHORIZED');
  assert.equal(afterB.status, 401);
  assert.equal(afterB.json.code, 'UNAUTHORIZED');

  const oldLogin = await login(TEST_PASSWORD);
  assert.equal(oldLogin.status, 401);
  assert.equal(oldLogin.json.code, 'INVALID_PASSWORD');

  const newLogin = await login(NEW_PASSWORD);
  assert.equal(newLogin.status, 200, newLogin.text);
  assert.ok(newLogin.cookie.startsWith('litgap_session='));
  const withNew = await projectsWith(newLogin.cookie);
  assert.equal(withNew.status, 200);
});
