'use strict';

const STEP_META = [
  { id: 1, label: '导入文献', hint: 'PDF / TXT / MD', title: '导入文献', description: '上传真实的文本型 PDF、TXT 或 Markdown。M1 不做 OCR，扫描件需要先转换为文本型 PDF。' },
  { id: 2, label: '解析与证据', hint: '分页文本 + 锚点', title: '解析与证据', description: '服务端解析原始文件、逐页抽取文本，并按页、字符区间和原句提取证据。每条证据都会校验 paper.text.slice(start, end) 是否等于 quote。' },
  { id: 3, label: '研究缺口', hint: '聚类与置信度', title: '研究缺口', description: '以 limitation、future work 与 contrast 句为种子，按关键词 Jaccard 聚类。每个缺口必须至少有一条 anchored 证据；anchor_failed 证据被隔离。' },
  { id: 4, label: '选题建议', hint: '带证据映射', title: '选题建议', description: '基于有证据的缺口生成研究建议。题目、RQ、创新点、设计与可行性是建议；文献事实只来自原文证据映射。' },
  { id: 5, label: '导出', hint: 'Markdown / JSON', title: '导出结果', description: '下载与界面一致的分析结果。报告包含证据表、缺口理由与选题证据映射；仅覆盖本轮上传的文献。' }
];

const CONFIDENCE_CLASS = { 高: 'confidence-high', 中: 'confidence-mid', 低: 'confidence-low' };
const TYPE_BADGE_CLASS = { method: 'blue', knowledge: 'teal', evidence: 'amber', practice: 'green' };
const STATUS_META = {
  created: { label: '待分析', className: 'gray' },
  analyzed: { label: '已分析', className: 'green' },
  error: { label: '需处理', className: 'red' }
};
const MAX_FILE_BYTES = 30 * 1024 * 1024;

const state = {
  health: null,
  projects: [],
  project: null,
  step: 1,
  busy: false,
  busyLabel: '',
  importNotice: null,
  analysisNotice: null,
  exportNotice: null,
  drawerReturnFocus: null,
  settingsReturn: null
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', { hour12: false });
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms} 毫秒`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${Math.round(seconds % 60)} 秒`;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function statusBadge(status) {
  const meta = STATUS_META[status] || { label: status || '未知', className: 'gray' };
  return `<span class="badge ${meta.className}">${esc(meta.label)}</span>`;
}

function parseStatusBadge(status) {
  if (status === 'parsed') return '<span class="badge green">已解析</span>';
  if (status === 'failed') return '<span class="badge red">解析失败</span>';
  return '<span class="badge gray">待分析</span>';
}

function activeStepMeta() {
  return STEP_META.find((item) => item.id === state.step) || STEP_META[0];
}

function noticeFromError(error, title = '操作未完成') {
  const messageParts = [error && error.message ? error.message : '发生未知错误。'];
  if (error && error.recover) messageParts.push(`恢复建议：${error.recover}`);
  return { tone: 'danger', title, message: messageParts.join(' ') };
}

async function api(path, options = {}) {
  const method = options.method || 'GET';
  const headers = {};
  let body;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store'
    });
  } catch {
    const error = new Error('无法连接服务器。请确认服务仍在运行，且访问地址正确。');
    error.code = 'NETWORK_ERROR';
    error.recover = '在 mvp/ 目录运行 npm start，并刷新页面。';
    throw error;
  }

  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = { error: raw.slice(0, 300) };
    }
  }

  if (!response.ok) {
    if (response.status === 401 && path !== '/api/login') {
      const invalidCredential = Boolean(data && data.code === 'INVALID_PASSWORD');
      if (!invalidCredential && !options.ignoreUnauthorized) handleSessionExpired();
      const error = new Error(data && data.error ? data.error : '未登录或会话已过期。');
      error.status = 401;
      error.code = data && data.code ? data.code : 'UNAUTHORIZED';
      error.sessionExpired = !invalidCredential;
      throw error;
    }
    const error = new Error(data && data.error ? data.error : `请求失败（HTTP ${response.status}）。`);
    error.status = response.status;
    error.code = data && data.code ? data.code : 'REQUEST_FAILED';
    error.recover = data && data.recover ? data.recover : '';
    error.details = data && data.details ? data.details : null;
    throw error;
  }

  return data;
}

async function apiText(path) {
  let response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new Error('无法连接服务器，请确认服务仍在运行。');
  }
  if (response.status === 401) {
    handleSessionExpired();
    const error = new Error('会话已过期，请重新登录。');
    error.sessionExpired = true;
    throw error;
  }
  if (!response.ok) {
    let message = `导出失败（HTTP ${response.status}）。`;
    try {
      const data = JSON.parse(await response.text());
      if (data.error) message = data.error;
      if (data.recover) message += ` ${data.recover}`;
    } catch {
      // Keep the generic HTTP message for non-JSON failures.
    }
    throw new Error(message);
  }
  return response.blob();
}

async function loadHealth() {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (!response.ok) throw new Error('health unavailable');
    state.health = await response.json();
  } catch {
    state.health = null;
  }
  renderHealth();
}

function renderHealth() {
  const badge = $('#healthBadge');
  const loginLabel = $('#loginModeLabel');
  if (!state.health) {
    badge.className = 'badge gray';
    badge.textContent = '服务未连接';
    loginLabel.textContent = '服务状态未知；请确认 npm start 已运行。';
    return;
  }
  if (state.health.mode === 'llm') {
    badge.className = 'badge blue';
    badge.textContent = 'LLM 已配置';
    loginLabel.textContent = '可选 LLM 增强已配置；失败会回退确定性规则。';
  } else {
    badge.className = 'badge teal';
    badge.textContent = '确定性模式';
    loginLabel.textContent = '确定性规则模式 · 未配置 LLM · 不发起外部网络调用。';
  }
}

function showLogin(message = '', tone = 'error') {
  closeDrawer();
  state.project = null;
  state.busy = false;
  state.importNotice = null;
  state.analysisNotice = null;
  state.exportNotice = null;
  state.settingsReturn = null;
  $('#loginView').hidden = false;
  $('#mainView').hidden = true;
  $('#projectsView').hidden = true;
  $('#workspaceView').hidden = true;
  $('#settingsView').hidden = true;
  $('#projectPill').hidden = true;
  const label = $('#loginMessage');
  label.textContent = message;
  label.className = 'form-message';
  if (message) label.classList.add(tone === 'ok' ? 'is-ok' : 'is-error');
  const button = $('#loginButton');
  button.disabled = false;
  button.textContent = '进入工作台';
  document.title = 'LitGap · 登录';
  if (message) {
    setTimeout(() => $('#passwordInput').focus(), 30);
  }
}

function handleSessionExpired() {
  showLogin('登录已失效或尚未登录。请重新输入访问口令。', 'error');
}

function showProjects() {
  closeDrawer();
  state.project = null;
  state.busy = false;
  state.importNotice = null;
  state.analysisNotice = null;
  state.exportNotice = null;
  state.settingsReturn = null;
  $('#loginView').hidden = true;
  $('#mainView').hidden = false;
  $('#projectsView').hidden = false;
  $('#workspaceView').hidden = true;
  $('#settingsView').hidden = true;
  $('#projectPill').hidden = true;
  document.title = 'LitGap · 项目';
  renderProjects();
  const formMessage = $('#projectsMessage');
  formMessage.textContent = '';
  formMessage.className = 'form-message';
}

function showWorkspace(focus = false) {
  if (!state.project) return;
  $('#loginView').hidden = true;
  $('#mainView').hidden = false;
  $('#projectsView').hidden = true;
  $('#workspaceView').hidden = false;
  $('#settingsView').hidden = true;
  document.title = `${state.project.name} · LitGap`;
  renderWorkspace();
  if (focus) {
    setTimeout(() => $('#workspaceMain').focus({ preventScroll: true }), 20);
  }
}

function showSettings() {
  state.settingsReturn = state.project ? 'workspace' : 'projects';
  closeDrawer();
  $('#loginView').hidden = true;
  $('#mainView').hidden = false;
  $('#projectsView').hidden = true;
  $('#workspaceView').hidden = true;
  $('#settingsView').hidden = false;
  const message = $('#settingsMessage');
  message.textContent = '';
  message.className = 'form-message';
  $('#passwordForm').reset();
  document.title = '设置 · LitGap';
  setTimeout(() => $('#currentPassword').focus({ preventScroll: true }), 20);
}

function leaveSettings() {
  const returnView = state.settingsReturn;
  state.settingsReturn = null;
  $('#settingsView').hidden = true;
  if (returnView === 'workspace' && state.project) {
    showWorkspace(true);
  } else {
    showProjects();
  }
}

function openDrawerPanel(title, subtitle, body) {
  const drawer = $('#drawer');
  state.drawerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  drawer.innerHTML = `
    <div class="drawer-head">
      <div>
        <div class="eyebrow">证据抽屉</div>
        <h2>${esc(title)}</h2>
        ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
      </div>
      <button class="modal-close" type="button" data-action="close-drawer" aria-label="关闭证据抽屉">×</button>
    </div>
    <div class="drawer-body">${body}</div>
  `;
  drawer.hidden = false;
  $('#drawerScrim').hidden = false;
  document.body.classList.add('drawer-open');
  setTimeout(() => {
    const closeButton = drawer.querySelector('[data-action="close-drawer"]');
    if (closeButton) closeButton.focus();
  }, 20);
}

function closeDrawer() {
  const drawer = $('#drawer');
  const wasOpen = !drawer.hidden;
  drawer.hidden = true;
  drawer.innerHTML = '';
  $('#drawerScrim').hidden = true;
  document.body.classList.remove('drawer-open');
  if (wasOpen && state.drawerReturnFocus && document.contains(state.drawerReturnFocus)) {
    state.drawerReturnFocus.focus();
  }
  state.drawerReturnFocus = null;
}

function showToast(message, tone = 'info') {
  const stack = $('#toastStack');
  const toast = document.createElement('div');
  toast.className = `toast ${tone === 'good' ? 'good' : tone === 'warn' ? 'warn' : tone === 'danger' ? 'danger' : ''}`.trim();
  const mark = document.createElement('span');
  mark.className = 'toast-mark';
  mark.textContent = tone === 'good' ? 'OK' : (tone === 'warn' || tone === 'danger' ? '!' : 'i');
  const text = document.createElement('span');
  text.textContent = String(message || '');
  toast.append(mark, text);
  stack.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4800);
}

function renderNotice(notice) {
  if (!notice) return '';
  const tone = ['warn', 'danger', 'good'].includes(notice.tone) ? notice.tone : '';
  const mark = tone === 'danger' || tone === 'warn' ? '!' : tone === 'good' ? 'OK' : 'i';
  return `<div class="banner ${tone}" role="${tone === 'danger' ? 'alert' : 'status'}">
    <span class="banner-mark" aria-hidden="true">${mark}</span>
    <div><strong>${esc(notice.title || '提示')}</strong><br>${esc(notice.message || '').replace(/\n/g, '<br>')}</div>
  </div>`;
}

function renderBusyNote(label) {
  if (!state.busy) return '';
  return `<div class="progress-note" role="status"><span class="spinner" aria-hidden="true"></span>${esc(label || state.busyLabel || '处理中…')}</div>
    <progress class="progress" max="100" aria-label="处理中"></progress>`;
}

function projectStatusSummary(project) {
  if (state.busy) {
    return `<span class="badge amber"><span class="spinner" aria-hidden="true"></span>${esc(state.busyLabel || '处理中')}</span>`;
  }
  if (project.status === 'error') return '<span class="badge red">需要处理</span>';
  if (project.resultsStale) return '<span class="badge amber">文献已变化</span>';
  if (project.status === 'analyzed') return '<span class="badge green">分析完成</span>';
  return '<span class="badge gray">待分析</span>';
}

function renderProjects() {
  const grid = $('#projectGrid');
  const empty = $('#projectsEmpty');
  const count = $('#projectListCount');
  count.textContent = state.projects.length ? `共 ${state.projects.length} 个` : '';
  if (!state.projects.length) {
    grid.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  grid.innerHTML = state.projects.map((project) => {
    const meta = STATUS_META[project.status] || { label: project.status || '未知', className: 'gray' };
    return `<article class="project-card">
      <button class="project-open" type="button" data-action="open-project" data-id="${esc(project.id)}" aria-label="打开项目 ${esc(project.name)}">
        <div class="project-meta">
          <span class="badge ${meta.className}">${esc(meta.label)}</span>
          ${project.mode ? `<span class="badge outline">${project.mode === 'llm' ? 'LLM 模式' : '确定性模式'}</span>` : ''}
        </div>
        <h3>${esc(project.name)}</h3>
        <p class="project-topic">${esc(project.topic || '未填写研究主题')}</p>
        <div class="project-stats">
          <span><b>${Number(project.paperCount) || 0}</b> 文献</span>
          <span><b>${Number(project.gapCount) || 0}</b> 缺口</span>
          <span><b>${Number(project.topicCount) || 0}</b> 选题</span>
        </div>
        ${project.lastError ? `<p class="project-topic">${esc(project.lastError)}</p>` : ''}
      </button>
      <div class="project-foot">
        <span>更新于 ${esc(formatDateTime(project.updatedAt))}</span>
        <button class="btn ghost small" type="button" data-action="delete-project" data-id="${esc(project.id)}" data-name="${esc(project.name)}">删除</button>
      </div>
    </article>`;
  }).join('');
}

function renderSidebar() {
  const project = state.project;
  const sidebar = $('#sidebarProject');
  const nav = $('#stepNav');
  if (!project) {
    sidebar.innerHTML = '';
    nav.innerHTML = '';
    return;
  }
  const counts = project.counts || {};
  sidebar.innerHTML = `
    <strong>${esc(project.name)}</strong>
    <span>${esc(project.topic || '未填写研究主题')}</span>
    <span class="status-line">${Number(counts.paperCount) || 0} 篇文献 · ${Number(counts.gapCount) || 0} 个缺口</span>
    <span class="status-line">${projectStatusSummary(project)}</span>
  `;

  const canStep2 = Number(counts.paperCount) > 0;
  const analyzed = Boolean(project.run) && project.status === 'analyzed' && !project.resultsStale;
  nav.innerHTML = STEP_META.map((step) => {
    const done = step.id === 1 ? canStep2
      : step.id === 2 ? analyzed
        : step.id === 3 ? analyzed && Number(counts.gapCount) > 0
          : step.id === 4 ? analyzed && Number(counts.topicCount) > 0
            : false;
    const disabled = state.busy ? ' disabled' : '';
    const current = state.step === step.id ? ' is-current' : '';
    return `<button class="step-item${current}${done && state.step !== step.id ? ' is-done' : ''}"
      type="button" data-action="go-step" data-step="${step.id}"
      ${state.step === step.id ? 'aria-current="step"' : ''}${disabled}>
      <span class="step-num">${step.id}</span>
      <span><strong>${esc(step.label)}</strong><small>${esc(step.hint)}</small></span>
    </button>`;
  }).join('');
}

function renderProjectPill() {
  const project = state.project;
  const pill = $('#projectPill');
  if (!project) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  $('#projectPillName').textContent = project.name;
  $('#projectPillMeta').textContent = `${Number(project.counts && project.counts.paperCount) || 0} 篇 · 第 ${state.step} 步`;
}

function renderWorkspace() {
  if (!state.project) return;
  renderProjectPill();
  renderSidebar();
  const meta = activeStepMeta();
  const main = $('#workspaceMain');
  const stepContent = renderStepContent();
  main.setAttribute('aria-busy', state.busy ? 'true' : 'false');
  main.innerHTML = `
    <header class="step-head">
      <div>
        <div class="eyebrow">Step ${state.step} / 05</div>
        <h1>${esc(meta.title)}</h1>
        <p>${esc(meta.description)}</p>
      </div>
      <div class="head-actions">${projectStatusSummary(state.project)}</div>
    </header>
    <div class="step-body">${stepContent}</div>
  `;
}

function renderStepContent() {
  if (state.step === 1) return renderImportStep();
  if (state.step === 2) return renderAnalysisStep();
  if (state.step === 3) return renderGapsStep();
  if (state.step === 4) return renderTopicsStep();
  return renderExportStep();
}

function renderPaperRow(paper) {
  const sourceLabel = paper.source === 'sample' ? '示例语料' : '本地上传';
  const detail = `${Number(paper.pageCount) || 0} 页 · ${formatBytes(paper.size)} · ${sourceLabel}`;
  return `<div class="doc-row">
    <div class="doc-avatar" aria-hidden="true">${esc(String(paper.type || '').toUpperCase().slice(0, 3))}</div>
    <div class="doc-main">
      <strong title="${esc(paper.name)}">${esc(paper.name)}</strong>
      <small>${esc(detail)}${paper.parseStatus === 'parsed' ? ` · ${Number(paper.textLength) || 0} 字符` : ''}</small>
      ${paper.parseError ? `<small class="doc-error">${esc(paper.parseError)}</small>` : ''}
    </div>
    <div class="doc-side">${parseStatusBadge(paper.parseStatus)}</div>
  </div>`;
}

function renderImportStep() {
  const project = state.project;
  const papers = project.papers || [];
  const counts = project.counts || {};
  const parsed = Number(counts.parsedPaperCount) || 0;
  const busyDisabled = state.busy ? ' disabled' : '';
  const staleBanner = project.resultsStale
    ? renderNotice({ tone: 'warn', title: '文献已变化', message: '此前分析结果仍被保留，但已标记为过期。请进入“解析与证据”重新分析后再使用缺口与选题。' })
    : '';
  const projectError = project.lastError
    ? renderNotice({ tone: 'danger', title: '上次分析未完成', message: project.lastError })
    : '';
  const list = papers.length
    ? `<div class="doc-list">${papers.map(renderPaperRow).join('')}</div>`
    : `<div class="empty small-empty"><strong>尚未导入文献</strong><span>上传文本型 PDF/TXT/MD，或载入 6 篇合成示例文献。</span></div>`;

  return `
    <div class="banner">
      <span class="banner-mark" aria-hidden="true">i</span>
      <div><strong>真实文件管线</strong><br>示例文献也只是输入文本；分析结果必须由同一解析、证据抽取和缺口管线生成，不使用预置结果。</div>
    </div>
    ${staleBanner}
    ${projectError}
    <div class="import-grid">
      <section class="card pad">
        <div class="section-title">
          <div><div class="eyebrow">Step 1</div><h2>上传或载入</h2></div>
          <span>单文件 ≤ 30MB · 单项目 ≤ 100 篇</span>
        </div>
        <button type="button" class="dropzone" id="dropzone" data-action="trigger-upload"${busyDisabled}>
          <span class="drop-icon" aria-hidden="true">+</span>
          <strong>选择或拖入文献</strong>
          <span>支持文本型 PDF、TXT、MD；扫描件与图片型 PDF 会明确报错</span>
        </button>
        <div class="upload-actions">
          <button type="button" class="btn secondary" data-action="load-sample"${busyDisabled}>载入 6 篇示例文献</button>
          <button type="button" class="btn ghost" data-action="trigger-upload"${busyDisabled}>选择本地文件</button>
        </div>
        ${renderBusyNote(state.busyLabel || '正在上传…')}
        ${renderNotice(state.importNotice)}
        <p class="note">上传后进入“解析与证据”运行分析。重新分析会重新解析全部文献并替换现有证据、缺口与选题。</p>
      </section>
      <aside class="stack-sm">
        <div class="card pad">
          <div class="section-title"><h3>项目概况</h3><span>${esc(state.project.status === 'error' ? '需处理' : '本地存储')}</span></div>
          <div class="stats-grid">
            <div class="stat"><span>文献</span><strong>${papers.length}</strong><small>已解析 ${parsed}</small></div>
            <div class="stat"><span>证据</span><strong>${Number(counts.evidenceCount) || 0}</strong><small>anchored ${Number(counts.anchoredEvidenceCount) || 0}</small></div>
            <div class="stat"><span>缺口</span><strong>${Number(counts.gapCount) || 0}</strong><small>需人工核查</small></div>
            <div class="stat"><span>选题</span><strong>${Number(counts.topicCount) || 0}</strong><small>研究建议</small></div>
          </div>
        </div>
        <div class="card pad">
          <h3>本轮边界</h3>
          <ul class="info-list">
            <li>不做 OCR：扫描件需先转为文本型 PDF。</li>
            <li>不做引文扩展、文献地图、查新和对话追问。</li>
            <li>分析为同步执行，文献较多时需等待。</li>
            <li>所有结果需人工核查，系统不判定研究价值。</li>
          </ul>
        </div>
      </aside>
    </div>
    <div class="section-spacer"></div>
    <section class="card pad">
      <div class="section-title">
        <div><div class="eyebrow">文献清单</div><h2>${papers.length} 篇输入</h2></div>
        <span>${parsed ? `${parsed} 篇已有解析文本` : '等待解析'}</span>
      </div>
      ${list}
    </section>
    <div class="sticky-action">
      <strong>${papers.length ? '文献已就绪' : '请先导入文献'}</strong>
      <span>${papers.length ? '下一步：解析并抽取证据' : '至少需要 1 篇文本型文献才能分析'}</span>
      <span class="spacer"></span>
      <button class="btn primary" type="button" data-action="go-step" data-step="2"${papers.length && !state.busy ? '' : ' disabled'}>继续：解析与证据 →</button>
    </div>
  `;
}

function renderSummaryStats(project) {
  const counts = project.counts || {};
  return `<div class="stats-grid">
    <div class="stat"><span>解析成功</span><strong>${Number(counts.parsedPaperCount) || 0}</strong><small>共 ${Number(counts.paperCount) || 0} 篇</small></div>
    <div class="stat"><span>证据</span><strong>${Number(counts.anchoredEvidenceCount) || 0}</strong><small>anchored · 失败 ${Number(counts.anchorFailedCount) || 0}</small></div>
    <div class="stat"><span>缺口</span><strong>${Number(counts.gapCount) || 0}</strong><small>4 类规则缺口</small></div>
    <div class="stat"><span>选题</span><strong>${Number(counts.topicCount) || 0}</strong><small>研究建议</small></div>
  </div>`;
}

function renderCompactEvidence(item) {
  const failed = item.anchorStatus !== 'anchored';
  return `<article class="evidence-item${failed ? ' is-failed' : ''}">
    <div class="evidence-top">
      <strong>${esc(item.paperName || item.paperId)} · 第 ${esc(item.page)} 页</strong>
      <span class="badge ${failed ? 'red' : 'green'}">${esc(failed ? 'anchor_failed' : 'anchored')}</span>
    </div>
    <div class="evidence-quote">${esc(item.quote)}</div>
    <div class="evidence-meta">
      <span>${esc(item.id)}</span>
      <span>${esc(item.kindLabel || item.kind)}</span>
      <span>字符 [${esc(item.start)}, ${esc(item.end)})</span>
      ${item.cue ? `<span>线索：${esc(item.cue)}</span>` : ''}
    </div>
  </article>`;
}

function renderAnalysisStep() {
  const project = state.project;
  const papers = project.papers || [];
  if (!papers.length) {
    return `<div class="empty">
      <strong>还没有可解析的文献</strong>
      <span>返回导入步骤上传文本型 PDF/TXT/MD 或载入示例语料。</span>
      <button class="btn primary" type="button" data-action="go-step" data-step="1">返回导入</button>
    </div>`;
  }
  const run = project.run;
  const hasRun = Boolean(run);
  const counts = project.counts || {};
  const buttonLabel = state.busy ? '分析进行中…' : hasRun ? '重新运行分析' : '开始解析与分析';
  const warnings = [];
  if (run && Array.isArray(run.warnings)) warnings.push(...run.warnings.map((message) => ({ tone: 'warn', title: '分析提示', message })));
  if (run && Array.isArray(run.errors)) {
    const llmErrors = run.errors.filter((item) => item.stage === 'llm');
    warnings.push(...llmErrors.map((item) => ({ tone: 'warn', title: 'LLM 回退', message: item.message })));
  }
  if (project.lastError) warnings.unshift({ tone: 'danger', title: '上次分析错误', message: project.lastError });
  if (project.resultsStale) warnings.unshift({ tone: 'warn', title: '结果已过期', message: '文献已变化，请重新分析后再依赖当前缺口与选题。' });

  const warningHtml = warnings.map(renderNotice).join('');
  const tableRows = papers.map((paper) => `<tr>
    <td><strong>${esc(paper.name)}</strong></td>
    <td>${esc(String(paper.type || '').toUpperCase())}</td>
    <td>${Number(paper.pageCount) || 0}</td>
    <td>${parseStatusBadge(paper.parseStatus)}</td>
    <td>${Number(paper.textLength) || 0}</td>
    <td>${paper.parseError ? `<span class="doc-error">${esc(paper.parseError)}</span>` : '—'}</td>
  </tr>`).join('');

  const evidence = state.project.evidence || [];
  const evidenceHtml = evidence.length
    ? `<div class="evidence-scroll">${evidence.map(renderCompactEvidence).join('')}</div>`
    : `<div class="empty small-empty"><strong>${hasRun ? '没有抽取到证据' : '尚未运行分析'}</strong><span>${hasRun ? '请确认文献正文含有可识别的 limitation / future work / contrast / claim 线索句。' : '运行分析后，这里会列出分页、字符偏移和原句。'}</span></div>`;

  return `
    <section class="card pad">
      <div class="analysis-toolbar">
        <div class="section-title">
          <div><div class="eyebrow">Local pipeline</div><h2>解析、证据与锚点</h2></div>
        </div>
        <span class="spacer"></span>
        <button class="btn primary" type="button" data-action="analyze"${state.busy ? ' disabled' : ''}>${buttonLabel}</button>
      </div>
      <p class="note">分析会逐篇解析上传原文件，抽取线索句，校验 paper.text.slice(start, end) === quote，再生成缺口与选题。当前为同步任务，页面会在完成后刷新结果。</p>
      ${renderBusyNote('正在解析文献、抽取证据、聚类缺口并生成选题…')}
      ${renderNotice(state.analysisNotice)}
      ${warningHtml}
    </section>
    <div class="section-spacer"></div>
    ${hasRun ? `
      <section class="card pad">
        <div class="section-title">
          <div><div class="eyebrow">Run summary</div><h2>本次运行</h2></div>
          <span>${esc(run.mode === 'llm' ? 'LLM 增强已生效' : '确定性规则结果')} · ${esc(formatDuration(run.durationMs))}</span>
        </div>
        ${renderSummaryStats(project)}
        <div class="evidence-meta">
          <span>运行 ID：${esc(run.id)}</span>
          <span>开始：${esc(formatDateTime(run.startedAt))}</span>
          <span>论文：${Number(run.parsedPaperCount) || 0} 解析 / ${Number(run.failedPaperCount) || 0} 失败</span>
          <span>LLM：${run.llm && run.llm.used ? '已增强' : (run.llm && run.llm.configured ? '已配置但未增强' : '未配置')}</span>
        </div>
      </section>
      <div class="section-spacer"></div>
    ` : ''}
    <section class="card pad">
      <div class="section-title"><div><div class="eyebrow">Documents</div><h2>解析状态</h2></div><span>${papers.length} 篇</span></div>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>文献</th><th>类型</th><th>页数</th><th>状态</th><th>字符数</th><th>错误</th></tr></thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </section>
    <div class="section-spacer"></div>
    <section class="card pad">
      <div class="section-title">
        <div><div class="eyebrow">Evidence</div><h2>可定位证据</h2></div>
        <span>${Number(counts.anchoredEvidenceCount) || 0} anchored · ${Number(counts.anchorFailedCount) || 0} 失败</span>
      </div>
      ${evidenceHtml}
    </section>
    <div class="sticky-action">
      <strong>${hasRun ? '证据抽取已完成' : '等待运行分析'}</strong>
      <span>${hasRun ? '下一步查看按关键词聚类出的研究缺口' : '点击上方按钮后生成本轮真实证据'}</span>
      <span class="spacer"></span>
      <button class="btn primary" type="button" data-action="go-step" data-step="3"${hasRun && !state.busy ? '' : ' disabled'}>查看研究缺口 →</button>
    </div>
  `;
}

function renderGapCard(gap) {
  const confidenceClass = CONFIDENCE_CLASS[gap.confidence] || 'confidence-low';
  const typeClass = TYPE_BADGE_CLASS[gap.type] || 'gray';
  const keywords = Array.isArray(gap.clusterKeywords) ? gap.clusterKeywords : [];
  return `<article class="gap-card">
    <div class="gap-head">
      <span class="badge ${typeClass}">${esc(gap.typeLabel || gap.type)}</span>
      <span class="badge ${confidenceClass}">${esc(gap.confidence)}置信度</span>
      <span class="spacer"></span>
      <span class="evidence-count">${Number(gap.evidenceCount) || 0} 条证据 · ${Number(gap.paperCount) || 0} 篇</span>
    </div>
    <h3>${esc(gap.title)}</h3>
    <p>${esc(gap.description)}</p>
    <div class="chip-list">${keywords.map((keyword) => `<span class="chip">${esc(keyword)}</span>`).join('')}</div>
    <div class="gap-foot">
      <span class="note">线索为规则推断，需核查原文。</span>
      <span class="spacer"></span>
      <button class="btn secondary small" type="button" data-action="open-gap" data-id="${esc(gap.id)}">查看证据</button>
    </div>
  </article>`;
}

function renderGapsStep() {
  const project = state.project;
  const run = project.run;
  if (!run) {
    return `<div class="empty">
      <strong>还没有缺口结果</strong>
      <span>先在“解析与证据”运行分析。缺口只能由 anchored 证据生成。</span>
      <button class="btn primary" type="button" data-action="go-step" data-step="2">去运行分析</button>
    </div>`;
  }
  const gaps = project.gaps || [];
  const counts = project.counts || {};
  if (!gaps.length) {
    const noEvidence = Number(counts.evidenceCount) === 0;
    return `<div class="banner warn">
      <span class="banner-mark" aria-hidden="true">!</span>
      <div><strong>本轮没有可输出的缺口</strong><br>${noEvidence ? '未抽取到证据句，无法生成缺口。' : '有线索句，但未形成至少一条 anchored 证据支持的聚类。'} 建议补充相关文献，确认 PDF 是文本型，或检查正文是否明确包含局限、未来工作、对比类表述。</div>
    </div>
    ${Number(counts.anchorFailedCount) > 0 ? renderNotice({ tone: 'warn', title: '锚点失败隔离', message: `${counts.anchorFailedCount} 条证据锚点校验失败，未参与缺口生成。请查看解析步骤。` }) : ''}
    <div class="sticky-action">
      <strong>没有缺口卡片</strong>
      <span>可返回解析步骤重新分析或补充文献</span>
      <span class="spacer"></span>
      <button class="btn secondary" type="button" data-action="go-step" data-step="1">补充文献</button>
      <button class="btn primary" type="button" data-action="go-step" data-step="2">重新分析</button>
    </div>`;
  }

  return `
    <div class="banner">
      <span class="banner-mark" aria-hidden="true">i</span>
      <div><strong>${gaps.length} 个候选缺口</strong><br>仅 anchored 证据进入卡片；置信度按文献数与证据数计算。请人工核查原句后再采用。</div>
    </div>
    ${Number(counts.anchorFailedCount) > 0 ? renderNotice({ tone: 'warn', title: '失败证据隔离', message: `${counts.anchorFailedCount} 条 anchor_failed 证据不参与缺口生成，也不进入主结论。` }) : ''}
    ${renderNotice(state.analysisNotice)}
    <div class="section-spacer"></div>
    <div class="gap-grid">${gaps.map(renderGapCard).join('')}</div>
    <div class="sticky-action">
      <strong>缺口来自本批文献</strong>
      <span>${gaps.length} 个缺口 · ${Number(counts.anchorFailedCount) || 0} 条失败证据被隔离</span>
      <span class="spacer"></span>
      <button class="btn primary" type="button" data-action="go-step" data-step="4"${state.busy ? ' disabled' : ''}>查看选题建议 →</button>
    </div>
  `;
}

function openGapEvidence(gapId) {
  const project = state.project;
  if (!project) return;
  const gap = (project.gaps || []).find((item) => item.id === gapId);
  if (!gap) {
    showToast('未找到该缺口。', 'warn');
    return;
  }
  const evidence = Array.isArray(gap.evidence) && gap.evidence.length
    ? gap.evidence
    : (project.evidence || []).filter((item) => (gap.evidenceIds || []).includes(item.id));
  const evidenceHtml = evidence.length
    ? evidence.map((item) => {
      const failed = item.anchorStatus !== 'anchored';
      return `<article class="drawer-evidence${failed ? ' is-failed' : ''}">
        <div class="evidence-top">
          <strong>${esc(item.paperName || item.paperId)} · 第 ${esc(item.page)} 页</strong>
          <span class="badge ${failed ? 'red' : 'green'}">${esc(item.anchorStatus)}</span>
        </div>
        <div class="drawer-quote">${esc(item.quote)}</div>
        <div class="evidence-meta">
          <span>${esc(item.id)}</span>
          <span>${esc(item.kindLabel || item.kind)}</span>
          <span>字符 [${esc(item.start)}, ${esc(item.end)})</span>
          <span>锚点：paper.text.slice(start, end) === quote</span>
        </div>
      </article>`;
    }).join('')
    : '<div class="empty small-empty"><strong>没有证据</strong><span>该缺口没有可显示的证据。</span></div>';

  const subtitle = `${gap.typeLabel || gap.type} · ${gap.confidence}置信度 · ${gap.paperCount} 篇文献`;
  const body = `
    <div class="drawer-section-title">缺口说明</div>
    <div class="drawer-reason">${esc(gap.description)}</div>
    <div class="drawer-section-title">置信度理由</div>
    <div class="drawer-reason">${esc(gap.rationale)}</div>
    <div class="drawer-section-title">证据（${evidence.length}）</div>
    ${evidenceHtml}
    <p class="note">锚点失败证据不参与缺口生成。这里展示的每条证据都可以用页码、字符区间和原句回到文献原文。</p>
  `;
  openDrawerPanel(gap.title, subtitle, body);
}

function renderTopicEvidence(topic) {
  const evidence = Array.isArray(topic.evidence) ? topic.evidence : [];
  if (!evidence.length) return '<p class="note">未提供证据映射。</p>';
  return `<div class="evidence-map">${evidence.map((item) => `
    <div class="evidence-map-item">
      <div class="map-meta">
        <span class="badge green">文献事实</span>
        <span>${esc(item.paperName || item.paperId)} · 第 ${esc(item.page)} 页</span>
        <span>${esc(item.id)}</span>
      </div>
      <div class="map-quote">${esc(item.quote)}</div>
    </div>
  `).join('')}</div>`;
}

function renderTopicCard(topic) {
  const gap = (state.project.gaps || []).find((item) => item.id === (topic.gapIds || [])[0]);
  const keyRefs = Array.isArray(topic.keyRefPapers) && topic.keyRefPapers.length
    ? topic.keyRefPapers
    : (topic.keyRefs || []).map((id) => ({ id, name: id }));
  const disclaimer = topic.factVsSuggestion && topic.factVsSuggestion.disclaimer
    ? topic.factVsSuggestion.disclaimer
    : '题目、RQ、创新点、研究设计与可行性为研究建议；文献事实只来自 evidenceIds 与原文引句。';
  const variantLabel = topic.variant === 'verification' ? '验证型扩展建议' : '主建议';
  return `<article class="topic-card">
    <div class="topic-header">
      <div>
        <div class="chip-list">
          <span class="badge teal">研究建议</span>
          <span class="badge outline">${esc(variantLabel)}</span>
          <span class="badge gray">${esc(topic.id)}</span>
        </div>
        <h2 class="topic-title">${esc(topic.title)}</h2>
        <p class="topic-sub">关联缺口：${(topic.gapIds || []).map(esc).join('、')} · 证据 ${Number((topic.evidenceIds || []).length)} 条</p>
      </div>
      ${gap ? `<button class="btn ghost small" type="button" data-action="open-gap" data-id="${esc(gap.id)}">查看来源缺口</button>` : ''}
    </div>
    <div class="topic-body">
      <div class="topic-main">
        <div class="topic-section">
          <h3>研究问题 RQ <span class="badge teal">研究建议</span></h3>
          <p>${esc(topic.rq)}</p>
        </div>
        <div class="topic-section">
          <h3>创新点 <span class="badge teal">研究建议</span></h3>
          <p>${esc(topic.innovation)}</p>
        </div>
        <div class="topic-section">
          <h3>研究设计 <span class="badge teal">研究建议</span></h3>
          <p>${esc(topic.design)}</p>
        </div>
        <div class="topic-section">
          <h3>可行性 <span class="badge teal">研究建议</span></h3>
          <p>${esc(topic.feasibility)}</p>
        </div>
      </div>
      <aside class="topic-aside">
        <div>
          <h3>关键文献 <span class="badge green">文献事实</span></h3>
          <div class="ref-list">${keyRefs.map((paper) => `<span class="ref-item">${esc(paper.name)}</span>`).join('') || '<span class="note">无</span>'}</div>
        </div>
        <div>
          <h3>证据映射 <span class="badge green">文献事实</span></h3>
          ${renderTopicEvidence(topic)}
        </div>
        <p class="fact-note">${esc(disclaimer)}</p>
      </aside>
    </div>
  </article>`;
}

function renderTopicsStep() {
  const project = state.project;
  const run = project.run;
  if (!run) {
    return `<div class="empty">
      <strong>还没有选题建议</strong>
      <span>选题只能从有 anchored 证据的缺口生成。请先运行分析。</span>
      <button class="btn primary" type="button" data-action="go-step" data-step="2">去运行分析</button>
    </div>`;
  }
  const topics = project.topics || [];
  if (!topics.length) {
    return `<div class="empty">
      <strong>没有生成选题</strong>
      <span>当前没有具备证据的缺口，或缺口未形成可用选题。请补充文献、重新分析，并检查正文中的局限/未来工作/对比线索。</span>
      <button class="btn secondary" type="button" data-action="go-step" data-step="3">查看缺口</button>
    </div>`;
  }
  return `
    <div class="banner">
      <span class="banner-mark" aria-hidden="true">i</span>
      <div><strong>${topics.length} 条研究建议</strong><br>每个选题都从缺口和 anchored 证据生成。题目、RQ、创新点、设计与可行性是建议，不是文献结论。</div>
    </div>
    ${renderNotice(state.analysisNotice)}
    <div class="section-spacer"></div>
    <div class="topic-grid">${topics.map(renderTopicCard).join('')}</div>
    <div class="sticky-action">
      <strong>选题建议已生成</strong>
      <span>继续导出报告，逐条核查证据后再写进开题或综述。</span>
      <span class="spacer"></span>
      <button class="btn primary" type="button" data-action="go-step" data-step="5"${state.busy ? ' disabled' : ''}>前往导出 →</button>
    </div>
  `;
}

function renderExportStep() {
  const project = state.project;
  if (!project.run) {
    return `<div class="empty">
      <strong>尚无可导出的分析结果</strong>
      <span>先完成解析与分析，再下载 Markdown 报告或 JSON 结果。</span>
      <button class="btn primary" type="button" data-action="go-step" data-step="2">去运行分析</button>
    </div>`;
  }
  const counts = project.counts || {};
  const stale = project.resultsStale
    ? renderNotice({ tone: 'warn', title: '导出内容可能已过期', message: '文献已变化，建议重新分析后再导出正式结果。' })
    : '';
  return `
    <div class="banner">
      <span class="banner-mark" aria-hidden="true">i</span>
      <div><strong>当前结果快照</strong><br>导出内容来自服务端当前项目状态，与界面中的证据、缺口和选题一致。</div>
    </div>
    ${stale}
    ${renderNotice(state.exportNotice)}
    <div class="section-spacer"></div>
    <section class="card pad">
      <div class="section-title">
        <div><div class="eyebrow">Snapshot</div><h2>结果摘要</h2></div>
        <span>${esc(project.run.mode === 'llm' ? 'LLM 增强已生效' : '确定性规则模式')} · ${esc(formatDuration(project.run.durationMs))}</span>
      </div>
      ${renderSummaryStats(project)}
      <div class="evidence-meta">
        <span>${Number(counts.anchoredEvidenceCount) || 0} 条 anchored 证据</span>
        <span>${Number(counts.anchorFailedCount) || 0} 条 anchor_failed（隔离）</span>
        <span>${Number(counts.gapCount) || 0} 个缺口</span>
        <span>${Number(counts.topicCount) || 0} 个选题建议</span>
      </div>
    </section>
    <div class="section-spacer"></div>
    <div class="export-grid">
      <article class="export-card">
        <span class="badge teal">Markdown</span>
        <h3>完整分析报告</h3>
        <p>包含范围声明、运行摘要、文献解析表、证据表、缺口理由与选题证据映射。适合直接阅读或二次编辑。</p>
        <button class="btn primary" type="button" data-action="download" data-format="md"${state.busy ? ' disabled' : ''}>下载 Markdown</button>
      </article>
      <article class="export-card">
        <span class="badge blue">JSON</span>
        <h3>结构化结果</h3>
        <p>包含项目元数据、文献状态、全部证据、缺口、选题与运行信息。不包含文献全文，便于程序处理与复核。</p>
        <button class="btn secondary" type="button" data-action="download" data-format="json"${state.busy ? ' disabled' : ''}>下载 JSON</button>
      </article>
    </div>
    ${renderBusyNote('正在生成导出文件…')}
    <div class="section-spacer"></div>
    <section class="card pad">
      <div class="section-title"><h3>导出前请核对</h3><span>M1 scope</span></div>
      <ul class="risk-list">
        <li>本轮只分析上传文献，不包含引文扩展、文献地图、查新或 OCR。</li>
        <li>缺口是规则聚类出的待核查线索，不是自动化研究结论。</li>
        <li>选题的题目、RQ、创新点、设计与可行性均为研究建议，不能当作文献事实引用。</li>
        <li>证据的页码与字符区间基于服务端解析后的文本；引用前请回到原文核查。</li>
        <li>JSON 不包含原始文献全文；如导师需要，请另行提供原文。</li>
      </ul>
    </section>
    <div class="sticky-action">
      <strong>导出可用</strong>
      <span>报告中的每个缺口至少关联 1 条 anchored 证据。</span>
      <span class="spacer"></span>
      <button class="btn ghost" type="button" data-action="go-step" data-step="4"${state.busy ? ' disabled' : ''}>返回选题</button>
    </div>
  `;
}

async function loadProjects(options = {}) {
  const data = await api('/api/projects', { ignoreUnauthorized: Boolean(options.ignoreUnauthorized) });
  state.projects = Array.isArray(data && data.projects) ? data.projects : [];
  return state.projects;
}

async function bootstrapSession() {
  try {
    await loadProjects({ ignoreUnauthorized: true });
    showProjects();
  } catch (error) {
    if (error.sessionExpired) {
      showLogin('');
      return;
    }
    showLogin(`无法加载项目：${error.message}`, 'error');
  }
}

async function openProject(projectId) {
  if (!projectId) return;
  try {
    const project = await api(`/api/projects/${encodeURIComponent(projectId)}`);
    state.project = project;
    state.importNotice = null;
    state.analysisNotice = null;
    state.exportNotice = null;
    state.busy = false;
    state.step = defaultStepForProject(project);
    showWorkspace(true);
  } catch (error) {
    if (error.sessionExpired) return;
    const message = $('#projectsMessage');
    message.textContent = `打开项目失败：${error.message}${error.recover ? ` ${error.recover}` : ''}`;
    message.className = 'form-message is-error';
    showToast(error.message, 'danger');
  }
}

function defaultStepForProject(project) {
  if (!project || !Array.isArray(project.papers) || project.papers.length === 0) return 1;
  if (!project.run) return 2;
  if (project.resultsStale || project.status === 'error') return 2;
  return 3;
}

function goToStep(step) {
  const numeric = Number(step);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 5) return;
  if (!state.project) return;
  state.step = numeric;
  renderWorkspace();
  setTimeout(() => $('#workspaceMain').focus({ preventScroll: true }), 20);
}

async function refreshProjectFromServer() {
  if (!state.project) return null;
  const projectId = state.project.id;
  try {
    state.project = await api(`/api/projects/${encodeURIComponent(projectId)}`);
    return state.project;
  } catch (error) {
    if (error.sessionExpired) return null;
    return null;
  }
}

async function createProject(event) {
  event.preventDefault();
  const nameInput = $('#projectNameInput');
  const topicInput = $('#projectTopicInput');
  const message = $('#projectsMessage');
  const button = $('#projectSubmit');
  const name = nameInput.value.trim();
  if (!name) {
    message.textContent = '请填写项目名称。';
    message.className = 'form-message is-error';
    nameInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = '创建中…';
  message.textContent = '';
  message.className = 'form-message';
  try {
    const project = await api('/api/projects', {
      method: 'POST',
      body: { name, topic: topicInput.value.trim() }
    });
    nameInput.value = '';
    topicInput.value = '';
    state.project = project;
    state.step = 1;
    state.busy = false;
    state.importNotice = null;
    state.analysisNotice = null;
    state.exportNotice = null;
    showWorkspace();
    showToast('项目已创建。接下来导入文献。', 'good');
  } catch (error) {
    if (error.sessionExpired) return;
    message.textContent = `创建失败：${error.message}${error.recover ? ` ${error.recover}` : ''}`;
    message.className = 'form-message is-error';
  } finally {
    button.disabled = false;
    button.textContent = '创建项目';
  }
}

async function deleteProject(projectId, projectName) {
  if (!projectId) return;
  const confirmed = window.confirm(`确定删除项目“${projectName || '未命名项目'}”吗？项目记录与上传原文件会一并删除，无法恢复。`);
  if (!confirmed) return;
  try {
    await api(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    showToast('项目已删除。', 'good');
    if (state.project && state.project.id === projectId) {
      showProjects();
    }
    await loadProjects();
    renderProjects();
  } catch (error) {
    if (error.sessionExpired) return;
    const message = $('#projectsMessage');
    message.textContent = `删除失败：${error.message}${error.recover ? ` ${error.recover}` : ''}`;
    message.className = 'form-message is-error';
    showToast(error.message, 'danger');
  }
}

function setLoginMessage(message, tone = 'error') {
  const label = $('#loginMessage');
  label.textContent = message || '';
  label.className = 'form-message';
  if (message) label.classList.add(tone === 'ok' ? 'is-ok' : 'is-error');
}

function setSettingsMessage(message, tone = 'error') {
  const label = $('#settingsMessage');
  label.textContent = message || '';
  label.className = 'form-message';
  if (message) label.classList.add(tone === 'ok' ? 'is-ok' : 'is-error');
}

async function submitPasswordChange() {
  const currentInput = $('#currentPassword');
  const newInput = $('#newPassword');
  const button = $('#passwordSubmit');
  const currentPassword = currentInput.value;
  const newPassword = newInput.value;

  if (button.disabled) return;
  if (!currentPassword) {
    setSettingsMessage('请输入当前口令。');
    currentInput.focus();
    return;
  }
  if (newPassword.length < 4) {
    setSettingsMessage('新口令至少需要 4 个字符。');
    newInput.focus();
    return;
  }

  button.disabled = true;
  button.textContent = '更新中…';
  setSettingsMessage('');
  try {
    await api('/api/password', {
      method: 'POST',
      body: { currentPassword, newPassword }
    });
    state.projects = [];
    state.project = null;
    state.settingsReturn = null;
    $('#passwordForm').reset();
    showLogin('口令已更新，所有会话需重新登录。', 'ok');
    showToast('口令已更新，所有会话已失效。', 'good');
  } catch (error) {
    if (error.sessionExpired) return;
    if (error.code === 'INVALID_PASSWORD') {
      setSettingsMessage('当前口令错误。');
    } else {
      setSettingsMessage(`${error.message}${error.recover ? ` ${error.recover}` : ''}`);
    }
  } finally {
    button.disabled = false;
    button.textContent = '更新口令';
  }
}

async function submitLogin(event) {
  event.preventDefault();
  const input = $('#passwordInput');
  const button = $('#loginButton');
  const password = input.value;
  if (!password) {
    setLoginMessage('请输入访问口令。');
    input.focus();
    return;
  }
  button.disabled = true;
  button.textContent = '验证中…';
  setLoginMessage('');
  try {
    await api('/api/login', { method: 'POST', body: { password } });
    input.value = '';
    await loadHealth();
    await loadProjects({ ignoreUnauthorized: false });
    showProjects();
    showToast('已进入共享工作区。', 'good');
  } catch (error) {
    if (error.status === 401) {
      const remaining = error.details && Number.isInteger(error.details.attemptsRemaining)
        ? `，还可尝试 ${error.details.attemptsRemaining} 次`
        : '';
      setLoginMessage(`口令错误${remaining}。`);
    } else if (error.status === 429) {
      const seconds = error.details && error.details.retryAfterSeconds ? error.details.retryAfterSeconds : null;
      setLoginMessage(`${error.message}${seconds ? ` ${seconds} 秒后可重试。` : ''}`);
    } else {
      setLoginMessage(`${error.message}${error.recover ? ` ${error.recover}` : ''}`);
    }
  } finally {
    button.disabled = false;
    button.textContent = '进入工作台';
  }
}

async function logout() {
  try {
    await api('/api/logout', { method: 'POST' });
  } catch {
    // Local logout still clears the client view if the session is gone.
  }
  state.projects = [];
  showLogin('');
  showToast('已退出。', 'info');
}

function startBusy(label) {
  state.busy = true;
  state.busyLabel = label || '处理中…';
  if (state.project) renderWorkspace();
}

function stopBusy() {
  state.busy = false;
  state.busyLabel = '';
  if (state.project) renderWorkspace();
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取本地文件失败。'));
    reader.readAsDataURL(file);
  });
}

async function handleFiles(fileList) {
  if (state.busy || !state.project) return;
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const projectId = state.project.id;
  state.importNotice = null;
  startBusy(`正在上传 ${files.length} 个文件…`);
  let added = 0;
  const failures = [];

  for (const file of files) {
    try {
      if (!/\.(pdf|txt|md)$/i.test(file.name)) {
        throw new Error('仅支持 PDF、TXT、MD 文件。');
      }
      if (!file.size) throw new Error('文件为空。');
      if (file.size > MAX_FILE_BYTES) {
        throw new Error('单个文件不能超过 30MB。');
      }
      state.busyLabel = `正在上传：${file.name}`;
      if (state.project) renderWorkspace();
      const dataUrl = await readFileAsDataURL(file);
      const comma = dataUrl.indexOf(',');
      if (comma < 0) throw new Error('浏览器无法读取文件内容。');
      const result = await api(`/api/projects/${encodeURIComponent(projectId)}/files`, {
        method: 'POST',
        body: { name: file.name, type: file.type || '', data: dataUrl.slice(comma + 1) }
      });
      if (result.project) state.project = result.project;
      added += Number(result.added) || 0;
    } catch (error) {
      if (error.sessionExpired) break;
      failures.push(`${file.name}：${error.message}`);
    }
  }

  await refreshProjectFromServer();
  state.busy = false;
  state.busyLabel = '';
  if (failures.length && added) {
    state.importNotice = {
      tone: 'warn',
      title: '部分文件上传成功',
      message: `已导入 ${added} 篇；失败 ${failures.length} 篇。${failures.join('；')}`
    };
    showToast('部分文件上传成功，请查看提示。', 'warn');
  } else if (failures.length) {
    state.importNotice = { tone: 'danger', title: '上传失败', message: failures.join('；') };
    showToast('文件上传失败。', 'danger');
  } else if (added) {
    state.importNotice = { tone: 'good', title: '上传成功', message: `已导入 ${added} 篇文献。请进入“解析与证据”运行分析。` };
    showToast(`已导入 ${added} 篇文献。`, 'good');
  }
  if (state.project) renderWorkspace();
}

async function loadSample() {
  if (state.busy || !state.project) return;
  const projectId = state.project.id;
  startBusy('正在载入 6 篇示例文献…');
  try {
    const result = await api(`/api/projects/${encodeURIComponent(projectId)}/sample`, { method: 'POST' });
    if (result.project) state.project = result.project;
    const added = Number(result.added) || 0;
    const skipped = Number(result.skipped) || 0;
    state.importNotice = {
      tone: 'good',
      title: added ? '示例语料已载入' : '示例语料已存在',
      message: added
        ? `新增 ${added} 篇${skipped ? `，跳过 ${skipped} 篇已存在示例` : ''}。示例只作为输入；请运行真实分析管线。`
        : '没有新增文件；示例文献已在当前项目中。'
    };
    state.step = 1;
    showToast(added ? `已载入 ${added} 篇示例文献。` : '示例文献已存在。', 'good');
  } catch (error) {
    if (!error.sessionExpired) {
      state.importNotice = noticeFromError(error, '载入示例失败');
      showToast(error.message, 'danger');
    }
  } finally {
    state.busy = false;
    state.busyLabel = '';
    if (state.project) renderWorkspace();
  }
}

async function runAnalysis() {
  if (state.busy || !state.project) return;
  const projectId = state.project.id;
  state.analysisNotice = null;
  startBusy('正在解析文献、抽取证据、聚类缺口并生成选题…');
  try {
    const project = await api(`/api/projects/${encodeURIComponent(projectId)}/analyze`, { method: 'POST' });
    state.project = project;
    state.step = 2;
    state.analysisNotice = {
      tone: 'good',
      title: '分析完成',
      message: `解析 ${project.counts.parsedPaperCount} 篇，抽取 ${project.counts.evidenceCount} 条证据，生成 ${project.counts.gapCount} 个缺口和 ${project.counts.topicCount} 个选题建议。`
    };
    showToast('分析完成。请逐条核查证据。', 'good');
  } catch (error) {
    if (!error.sessionExpired) {
      state.analysisNotice = noticeFromError(error, '分析失败');
      await refreshProjectFromServer();
      showToast(error.message, 'danger');
    }
  } finally {
    state.busy = false;
    state.busyLabel = '';
    if (state.project) {
      state.step = 2;
      renderWorkspace();
    }
  }
}

async function downloadExport(format) {
  if (state.busy || !state.project) return;
  if (!['md', 'json'].includes(format)) return;
  const project = state.project;
  const projectId = project.id;
  startBusy(`正在生成 ${format === 'md' ? 'Markdown' : 'JSON'} 文件…`);
  try {
    const url = `/api/projects/${encodeURIComponent(projectId)}/export.${format}`;
    const blob = await apiText(url);
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `litgap-${projectId}.${format}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
    state.exportNotice = { tone: 'good', title: '导出已开始', message: `浏览器正在下载 ${link.download}。文件内容与当前界面结果一致。` };
    showToast('导出文件已开始下载。', 'good');
  } catch (error) {
    if (!error.sessionExpired) {
      state.exportNotice = noticeFromError(error, '导出失败');
      showToast(error.message, 'danger');
    }
  } finally {
    state.busy = false;
    state.busyLabel = '';
    if (state.project) renderWorkspace();
  }
}

function bindEvents() {
  $('#loginForm').addEventListener('submit', submitLogin);
  $('#projectForm').addEventListener('submit', createProject);
  $('#passwordForm').addEventListener('submit', (event) => {
    event.preventDefault();
    submitPasswordChange();
  });
  $('#passwordForm').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitPasswordChange();
    }
  });
  $('#fileInput').addEventListener('change', (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    handleFiles(files);
  });

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (!trigger || trigger.disabled) return;
    const action = trigger.dataset.action;
    if (state.busy && action !== 'close-drawer') return;

    if (action === 'trigger-upload') {
      $('#fileInput').click();
      return;
    }
    if (action === 'load-sample') {
      loadSample();
      return;
    }
    if (action === 'open-project') {
      openProject(trigger.dataset.id);
      return;
    }
    if (action === 'open-settings') {
      showSettings();
      return;
    }
    if (action === 'settings-back') {
      leaveSettings();
      return;
    }
    if (action === 'change-password') {
      submitPasswordChange();
      return;
    }
    if (action === 'delete-project') {
      deleteProject(trigger.dataset.id, trigger.dataset.name);
      return;
    }
    if (action === 'go-projects') {
      showProjects();
      loadProjects().then(renderProjects).catch((error) => {
        if (!error.sessionExpired) showToast(error.message, 'danger');
      });
      return;
    }
    if (action === 'go-step') {
      goToStep(trigger.dataset.step);
      return;
    }
    if (action === 'analyze') {
      runAnalysis();
      return;
    }
    if (action === 'open-gap') {
      openGapEvidence(trigger.dataset.id);
      return;
    }
    if (action === 'close-drawer') {
      closeDrawer();
      return;
    }
    if (action === 'download') {
      downloadExport(trigger.dataset.format);
      return;
    }
    if (action === 'logout') {
      logout();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('#drawer').hidden) {
      closeDrawer();
    }
  });

  document.addEventListener('dragover', (event) => {
    const zone = event.target.closest('#dropzone');
    if (!zone || state.busy) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    zone.classList.add('is-dragover');
  });

  document.addEventListener('dragleave', (event) => {
    const zone = event.target.closest('#dropzone');
    if (!zone) return;
    if (!event.relatedTarget || !zone.contains(event.relatedTarget)) {
      zone.classList.remove('is-dragover');
    }
  });

  document.addEventListener('drop', (event) => {
    const zone = event.target.closest('#dropzone');
    if (!zone || state.busy) return;
    event.preventDefault();
    zone.classList.remove('is-dragover');
    if (event.dataTransfer && event.dataTransfer.files) {
      handleFiles(event.dataTransfer.files);
    }
  });
}

function init() {
  bindEvents();
  loadHealth();
  bootstrapSession();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
