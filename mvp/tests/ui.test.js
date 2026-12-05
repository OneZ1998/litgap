'use strict';

/**
 * LitGap M1 · 浏览器 UI 测试（Test 角色独立编写）
 *
 * 使用 puppeteer-core 驱动本机 Edge（可用 EDGE_PATH 覆盖），启动独立服务进程：
 *   UI-01：登录 → 新建项目 → 载入 6 篇示例 → 开始解析与分析 → 缺口卡片 →
 *          打开证据抽屉 → 选题建议 → 导出页。
 *   UI-02：设置 → 访问与口令，确认 #currentPassword / #newPassword 与改密按钮存在；
 *          断言页面无未捕获 JS 异常。
 *
 * 登录输入框实际 id 为 #passwordInput（见 public/index.html），不是 #password。
 *
 * 运行（Git Bash）：
 *   cd /c/Users/Myqian/mvp
 *   LLM_BASE_URL= LLM_API_KEY= LLM_MODEL= MVP_PASSWORD=demo UI_PORT=3105 \
 *     node --test --test-concurrency=1 tests/ui.test.js
 *
 * 若 Edge 不在默认路径，可设置：
 *   EDGE_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
 *
 * 本测试只创建并删除 [TEST] 前缀项目；不修改实现。
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const store = require('../src/store');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.UI_PORT || 3105);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_PASSWORD = process.env.MVP_PASSWORD || 'demo';
const EDGE_PATH = process.env.EDGE_PATH
  || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROJECT_NAME = `[TEST] UI 全链路 ${Date.now()}`;
const LONG_TIMEOUT = 120000;

let child = null;
let childLogs = '';
let browser = null;
let page = null;
const pageErrors = [];
const trackedProjects = new Set();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) return false;
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return true;
    } catch {
      // 等待端口监听。
    }
    await delay(250);
  }
  return false;
}

before(async () => {
  try {
    await fs.access(EDGE_PATH);
  } catch {
    throw new Error(
      `未找到 Edge：${EDGE_PATH}。请设置 EDGE_PATH 指向 msedge.exe 后重试。`
    );
  }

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

  const healthy = await waitForHealth();
  assert.ok(
    healthy,
    `UI 测试服务未能在 ${BASE_URL} 启动。子进程输出：\n${childLogs}`
  );

  browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: true,
    defaultViewport: { width: 1440, height: 900 },
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  page = await browser.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror', (error) => {
    pageErrors.push(error && error.message ? error.message : String(error));
  });
});

after(async () => {
  if (page) {
    try {
      await page.close();
    } catch {
      // 页面可能已关闭。
    }
  }
  if (browser) {
    try {
      await browser.close();
    } catch {
      // 浏览器可能已退出。
    }
  }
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
  for (const id of [...trackedProjects]) {
    try {
      await store.deleteProject(id);
    } catch {
      // 用例已删除或不存在。
    }
  }
});

test('UI-01 浏览器全链路：登录→建项目→示例→分析→缺口→证据→选题→导出', { timeout: 240000 }, async () => {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#passwordInput', { visible: true });
  await page.type('#passwordInput', TEST_PASSWORD);
  await page.click('#loginButton');
  await page.waitForFunction(
    () => {
      const view = document.querySelector('#projectsView');
      return view && !view.hidden;
    },
    { timeout: 30000 }
  );

  await page.waitForSelector('#projectNameInput', { visible: true });
  await page.type('#projectNameInput', PROJECT_NAME);
  await page.type('#projectTopicInput', 'citation verification UI regression');
  await page.click('#projectSubmit');
  await page.waitForFunction(
    () => {
      const view = document.querySelector('#workspaceView');
      return view && !view.hidden;
    },
    { timeout: 30000 }
  );

  const projectId = await page.evaluate(async (name) => {
    const res = await fetch('/api/projects');
    if (!res.ok) return null;
    const data = await res.json();
    const found = (data.projects || []).find((item) => item.name === name);
    return found ? found.id : null;
  }, PROJECT_NAME);
  assert.ok(projectId, '创建项目后未在项目列表中找到 UI 测试项目');
  trackedProjects.add(projectId);

  await page.waitForSelector('[data-action="load-sample"]', { visible: true });
  await page.click('[data-action="load-sample"]');
  await page.waitForFunction(
    () => {
      const main = document.querySelector('#workspaceMain');
      return main && main.innerText.includes('6 篇输入');
    },
    { timeout: 30000 }
  );

  await page.click('#stepNav [data-action="go-step"][data-step="2"]');
  await page.waitForSelector('button[data-action="analyze"]', { visible: true });
  await page.click('button[data-action="analyze"]');
  await page.waitForFunction(
    () => {
      const text = document.body.innerText;
      return text.includes('分析完成') || text.includes('分析失败') || text.includes('上次分析错误');
    },
    { timeout: LONG_TIMEOUT }
  );
  const analysisText = await page.$eval('#workspaceMain', (el) => el.innerText);
  assert.ok(
    analysisText.includes('分析完成'),
    `页面分析未成功，工作区文本：${analysisText.slice(0, 800)}`
  );
  assert.ok(analysisText.includes('anchored'));
  assert.ok(analysisText.includes('重新运行分析'));

  await page.click('#stepNav [data-action="go-step"][data-step="3"]');
  await page.waitForFunction(
    () => document.querySelectorAll('.gap-card').length > 0,
    { timeout: 30000 }
  );
  const gapCardCount = await page.$$eval('.gap-card', (cards) => cards.length);
  assert.ok(gapCardCount >= 1, '研究缺口页应至少出现 1 张缺口卡片');
  const gapText = await page.$eval('#workspaceMain', (el) => el.innerText);
  assert.ok(gapText.includes('置信度'));
  assert.ok(gapText.includes('查看证据'));

  await page.click('.gap-card [data-action="open-gap"]');
  await page.waitForFunction(
    () => {
      const drawer = document.querySelector('#drawer');
      return drawer
        && !drawer.hidden
        && drawer.querySelectorAll('.drawer-evidence').length > 0;
    },
    { timeout: 15000 }
  );
  const drawerText = await page.$eval('#drawer', (el) => el.innerText);
  assert.ok(drawerText.includes('证据（'));
  assert.ok(drawerText.includes('anchored'));
  assert.ok(drawerText.includes('paper.text.slice(start, end) === quote'));
  const firstQuote = await page.$eval('.drawer-quote', (el) => el.textContent.trim());
  assert.ok(firstQuote.length > 0, '证据抽屉中的原句不应为空');

  await page.click('#drawer [data-action="close-drawer"]');
  await page.waitForFunction(
    () => {
      const drawer = document.querySelector('#drawer');
      return drawer && drawer.hidden;
    },
    { timeout: 10000 }
  );

  await page.click('#stepNav [data-action="go-step"][data-step="4"]');
  await page.waitForFunction(
    () => document.querySelectorAll('.topic-card').length > 0,
    { timeout: 30000 }
  );
  const topicText = await page.$eval('#workspaceMain', (el) => el.innerText);
  assert.ok(topicText.includes('研究建议'));
  assert.ok(topicText.includes('文献事实'));
  assert.ok(topicText.includes('证据映射'));
  const evidenceMapCount = await page.$$eval('.evidence-map-item', (items) => items.length);
  assert.ok(evidenceMapCount >= 1, '选题页应至少出现 1 条证据映射');

  await page.click('#stepNav [data-action="go-step"][data-step="5"]');
  await page.waitForSelector('[data-action="download"][data-format="md"]', {
    visible: true
  });
  const exportText = await page.$eval('#workspaceMain', (el) => el.innerText);
  assert.ok(exportText.includes('下载 Markdown'));
  assert.ok(exportText.includes('下载 JSON'));
  assert.ok(exportText.includes('导出前请核对'));
  assert.ok(exportText.includes('结果摘要'));
});

test('UI-02 设置→访问与口令：改密表单与输入框存在', { timeout: 60000 }, async () => {
  await page.click('[data-action="open-settings"]');
  await page.waitForFunction(
    () => {
      const settings = document.querySelector('#settingsView');
      return settings && !settings.hidden;
    },
    { timeout: 15000 }
  );
  await page.waitForSelector('#currentPassword', { visible: true });
  await page.waitForSelector('#newPassword', { visible: true });

  const settingsText = await page.$eval('#settingsView', (el) => el.innerText);
  assert.ok(settingsText.includes('修改访问口令'));
  assert.ok(settingsText.includes('全部会话立即失效'));
  assert.ok(settingsText.includes('至少 4 个字符'));

  const changeButton = await page.$eval(
    '#passwordSubmit',
    (el) => ({
      action: el.dataset.action,
      type: el.type,
      text: el.textContent.trim()
    })
  );
  assert.equal(changeButton.action, 'change-password');
  assert.equal(changeButton.type, 'button');
  assert.equal(changeButton.text, '更新口令');

  assert.deepEqual(pageErrors, [], `页面出现未捕获异常：${pageErrors.join(' | ')}`);

  const projectId = [...trackedProjects][0];
  if (projectId) {
    const status = await page.evaluate(async (id) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      return res.status;
    }, projectId);
    assert.equal(status, 200, 'UI 测试项目清理失败');
    trackedProjects.delete(projectId);
  }
});
