'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./src/config');
const auth = require('./src/auth');
const store = require('./src/store');
const analyze = require('./src/analyze');
const exportTools = require('./src/export');
const textTools = require('./src/text');

const projectLocks = new Map();
const startedAt = new Date().toISOString();

class HttpError extends Error {
  constructor(message, status = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function recoverFor(code) {
  const messages = {
    UNAUTHORIZED: '请返回登录页输入访问口令。',
    INVALID_PASSWORD: '检查口令后重试；默认演示口令见 README。',
    NEW_PASSWORD_TOO_SHORT: '新口令至少 4 个字符，请重新输入。',
    LOGIN_LOCKED: '请等待锁定时间结束后再试。',
    TOO_LARGE_BODY: '请求体过大；单文件上限 30MB，请分批上传。',
    FILE_TOO_LARGE: '单文件不超过 30MB，请压缩或拆分文件。',
    TOO_MANY_PAPERS: '单项目最多 100 篇文献；请新建项目或分批处理。',
    UNSUPPORTED_FILE_TYPE: '仅支持文本型 PDF、TXT 和 MD。',
    INVALID_PDF_FILE: '换用可正常打开的文本型 PDF。',
    NOT_TEXT_FILE: '另存为 UTF-8 的 TXT 或 MD 后重试。',
    NO_PARSEABLE_PAPERS: '换用文本型 PDF/TXT/MD；扫描件请先用 OCR 工具转换。',
    NOT_ANALYZED: '请先完成解析与分析。',
    PROJECT_NOT_FOUND: '返回项目列表并刷新后重试。',
    PAPER_FILE_MISSING: '重新导入该文献后再分析。',
    NO_PAPERS: '先上传文献或载入示例语料。',
    LLM_CONFIG_ERROR: '检查 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL。'
  };
  return messages[code] || '刷新页面后重试；若持续失败，请查看服务端终端日志。';
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self' blob:; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
  };
}

function applyHeaders(res, extra = {}) {
  for (const [key, value] of Object.entries({ ...securityHeaders(), ...extra })) {
    res.setHeader(key, value);
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  applyHeaders(res, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.writeHead(status);
  res.end(body);
}

function sendApiError(res, status, code, message, details = null, extraHeaders = {}) {
  const payload = {
    error: message,
    code,
    recover: recoverFor(code)
  };
  if (details) payload.details = details;
  sendJson(res, status, payload, extraHeaders);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8', headers = {}) {
  if (res.writableEnded) return;
  applyHeaders(res, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...headers
  });
  res.writeHead(status);
  res.end(text);
}

function readRequestBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const declaredLength = Number(req.headers['content-length']);
    if (Number.isFinite(declaredLength) && declaredLength > limitBytes) {
      req.resume();
      reject(new HttpError('请求体超过大小限制。', 413, 'TOO_LARGE_BODY'));
      return;
    }

    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limitBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError('请求体超过大小限制。', 413, 'TOO_LARGE_BODY'));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
    req.on('error', () => {
      reject(new HttpError('读取请求体失败。', 400, 'REQUEST_READ_FAILED'));
    });
  });
}

async function readJsonBody(req, limitBytes = config.maxJsonBodyBytes) {
  const buffer = await readRequestBody(req, limitBytes);
  if (buffer.length === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new HttpError('请求体必须是合法 JSON。', 400, 'INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError('JSON 请求体必须是对象。', 400, 'INVALID_JSON');
  }
  return parsed;
}

function clientIp(req) {
  return String(req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

function withProjectLock(projectId, fn) {
  const previous = projectLocks.get(projectId) || Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  let tail;
  tail = run.then(() => undefined, () => undefined).finally(() => {
    if (projectLocks.get(projectId) === tail) {
      projectLocks.delete(projectId);
    }
  });
  projectLocks.set(projectId, tail);
  return run;
}

function cleanUploadName(name) {
  const raw = String(name || '').replace(/\\/g, '/');
  const base = path.posix.basename(raw).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!base) throw new HttpError('文件名不能为空。', 400, 'INVALID_FILE_NAME');
  if (base.length > 240) throw new HttpError('文件名过长。', 400, 'INVALID_FILE_NAME');
  return base;
}

function paperTypeFromName(name) {
  const extension = path.extname(name).toLowerCase();
  if (extension === '.pdf') return 'pdf';
  if (extension === '.txt') return 'txt';
  if (extension === '.md') return 'md';
  throw new HttpError('仅支持 PDF、TXT、MD 文件。', 415, 'UNSUPPORTED_FILE_TYPE');
}

function mimeForType(type) {
  if (type === 'pdf') return 'application/pdf';
  if (type === 'md') return 'text/markdown';
  return 'text/plain';
}

function decodeBase64Strict(data) {
  if (typeof data !== 'string' || !data.trim()) {
    throw new HttpError('文件 data 必须是非空 base64 字符串。', 400, 'INVALID_BASE64');
  }
  let cleaned = data.trim();
  if (/^data:[^,]*,/i.test(cleaned)) {
    const comma = cleaned.indexOf(',');
    const meta = cleaned.slice(0, comma).toLowerCase();
    if (!meta.includes(';base64')) {
      throw new HttpError('data URL 必须使用 base64 编码。', 400, 'INVALID_BASE64');
    }
    cleaned = cleaned.slice(comma + 1);
  }
  cleaned = cleaned.replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    throw new HttpError('base64 内容不合法。', 400, 'INVALID_BASE64');
  }
  if (cleaned.length % 4 === 1) {
    throw new HttpError('base64 内容不合法。', 400, 'INVALID_BASE64');
  }
  const padded = cleaned.length % 4 === 0 ? cleaned : cleaned.padEnd(cleaned.length + (4 - cleaned.length % 4), '=');
  const buffer = Buffer.from(padded, 'base64');
  if (buffer.length === 0) {
    throw new HttpError('文件为空。', 400, 'EMPTY_FILE');
  }
  const roundTrip = buffer.toString('base64').replace(/=+$/g, '');
  if (roundTrip !== padded.replace(/=+$/g, '')) {
    throw new HttpError('base64 内容不合法。', 400, 'INVALID_BASE64');
  }
  return buffer;
}

function prepareUpload(entry, projectId) {
  if (!entry || typeof entry !== 'object') {
    throw new HttpError('上传条目必须是对象。', 400, 'INVALID_UPLOAD');
  }
  const name = cleanUploadName(entry.name);
  const type = paperTypeFromName(name);
  const declaredBase64 = typeof entry.data === 'string' ? entry.data.trim() : '';
  const approximateBytes = Math.floor(declaredBase64.replace(/\s+/g, '').length * 3 / 4);
  if (approximateBytes > config.maxFileBytes + 4) {
    throw new HttpError('单个文件不能超过 30MB。', 413, 'FILE_TOO_LARGE');
  }

  const buffer = decodeBase64Strict(entry.data);
  if (buffer.length > config.maxFileBytes) {
    throw new HttpError('单个文件不能超过 30MB。', 413, 'FILE_TOO_LARGE');
  }
  if (type === 'pdf' && buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new HttpError('PDF 文件头无效，可能不是真实 PDF。', 415, 'INVALID_PDF_FILE');
  }
  if (type === 'txt' || type === 'md') {
    try {
      textTools.assertLikelyTextBuffer(buffer);
    } catch (error) {
      throw new HttpError(error.message, 415, 'NOT_TEXT_FILE');
    }
  }

  return {
    id: crypto.randomUUID(),
    projectId,
    name,
    type,
    mime: mimeForType(type),
    size: buffer.length,
    source: 'upload',
    buffer,
    createdAt: new Date().toISOString(),
    parseStatus: 'pending',
    parseError: null,
    pageCount: 0,
    textLength: 0,
    title: textTools.titleFromName(name)
  };
}

function publicPaper(paper) {
  return {
    id: paper.id,
    name: paper.name,
    type: paper.type,
    size: paper.size,
    source: paper.source,
    sampleFile: paper.sampleFile || null,
    parseStatus: paper.parseStatus,
    parseError: paper.parseError,
    pageCount: paper.pageCount || 0,
    textLength: paper.textLength || 0,
    createdAt: paper.createdAt
  };
}

function markImportedState(project) {
  project.status = 'created';
  project.lastError = null;
  project.resultsStale = Boolean(project.run || project.evidence.length || project.gaps.length || project.topics.length);
}

async function persistPreparedUploads(project, prepared) {
  const storedPaths = [];
  const papers = [];
  try {
    for (const item of prepared) {
      const storedPath = await store.saveUploadedFile(project.id, item.id, item.type, item.buffer);
      storedPaths.push(storedPath);
      const { buffer, ...paper } = item;
      paper.storedPath = storedPath;
      papers.push(paper);
    }
    project.papers.push(...papers);
    markImportedState(project);
    await store.saveProject(project);
    return papers;
  } catch (error) {
    await Promise.all(storedPaths.map((storedPath) => store.removeUploadedFile(storedPath)));
    throw error;
  }
}

async function handleLogin(req, res) {
  if (req.method !== 'POST') {
    sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '登录接口只支持 POST。');
    return;
  }
  const body = await readJsonBody(req, 64 * 1024);
  const result = auth.checkLogin(clientIp(req), typeof body.password === 'string' ? body.password : '');
  if (!result.ok) {
    const headers = {};
    if (result.retryAfterSeconds) headers['Retry-After'] = String(result.retryAfterSeconds);
    sendApiError(res, result.status, result.code, result.message, {
      attemptsRemaining: result.attemptsRemaining,
      retryAfterSeconds: result.retryAfterSeconds
    }, headers);
    return;
  }
  sendJson(res, 200, { ok: true, expiresAt: new Date(result.expiresAt).toISOString() }, {
    'Set-Cookie': auth.sessionCookie(result.token, result.expiresAt)
  });
}

function handleHealth(req, res) {
  if (req.method !== 'GET') {
    sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '健康检查只支持 GET。');
    return;
  }
  sendJson(res, 200, {
    ok: true,
    service: 'litgap-mvp',
    version: config.version,
    mode: config.llm.configured ? 'llm' : 'deterministic',
    llmConfigured: config.llm.configured,
    llmConfigError: config.llm.configError || null,
    startedAt,
    limits: {
      maxFileBytes: config.maxFileBytes,
      maxPapersPerProject: config.maxPapersPerProject
    }
  });
}

async function handleProjectsCollection(req, res) {
  if (req.method === 'GET') {
    const projects = await store.listProjects();
    sendJson(res, 200, { projects });
    return;
  }
  if (req.method === 'POST') {
    const body = await readJsonBody(req, 64 * 1024);
    const project = await store.createProject({ name: body.name, topic: body.topic });
    sendJson(res, 201, exportTools.toClientProject(project));
    return;
  }
  sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '项目列表只支持 GET 或 POST。');
}

async function handleProject(req, res, projectId, subPath) {
  if (!subPath) {
    if (req.method === 'GET') {
      const project = await store.getProject(projectId);
      sendJson(res, 200, exportTools.toClientProject(project));
      return;
    }
    if (req.method === 'DELETE') {
      return withProjectLock(projectId, async () => {
        await store.deleteProject(projectId);
        sendJson(res, 200, { ok: true, deleted: projectId });
      });
    }
    sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '项目只支持 GET 或 DELETE。');
    return;
  }

  if (subPath === 'files') {
    if (req.method !== 'POST') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '文献上传只支持 POST。');
      return;
    }
    const body = await readJsonBody(req);
    const entries = Array.isArray(body.files)
      ? body.files
      : (body.file && typeof body.file === 'object' ? [body.file] : [body]);
    if (entries.length === 0) {
      throw new HttpError('没有收到文件。', 400, 'NO_FILES');
    }

    return withProjectLock(projectId, async () => {
      const project = await store.getProject(projectId);
      if (project.papers.length + entries.length > config.maxPapersPerProject) {
        throw new HttpError(`单项目最多 ${config.maxPapersPerProject} 篇文献。`, 422, 'TOO_MANY_PAPERS');
      }
      const prepared = entries.map((entry) => prepareUpload(entry, projectId));
      const papers = await persistPreparedUploads(project, prepared);
      sendJson(res, 201, {
        ok: true,
        added: papers.length,
        papers: papers.map(publicPaper),
        project: exportTools.toClientProject(project)
      });
    });
    return;
  }

  if (subPath === 'sample') {
    if (req.method !== 'POST') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '示例语料载入只支持 POST。');
      return;
    }
    return withProjectLock(projectId, async () => {
      const project = await store.getProject(projectId);
      const filenames = await store.listSampleFiles();
      const existingSamples = new Set(project.papers.filter((paper) => paper.source === 'sample').map((paper) => paper.sampleFile));
      const missing = filenames.filter((filename) => !existingSamples.has(filename));
      if (missing.length === 0) {
        sendJson(res, 200, {
          ok: true,
          added: 0,
          skipped: filenames.length,
          project: exportTools.toClientProject(project),
          message: '示例文献已全部载入。'
        });
        return;
      }
      if (project.papers.length + missing.length > config.maxPapersPerProject) {
        throw new HttpError(`载入全部示例后超过单项目 ${config.maxPapersPerProject} 篇上限。`, 422, 'TOO_MANY_PAPERS');
      }

      const prepared = [];
      for (const filename of missing) {
        const buffer = await store.readSampleFile(filename);
        if (buffer.length > config.maxFileBytes) {
          throw new HttpError(`示例文件 ${filename} 超过 30MB。`, 413, 'FILE_TOO_LARGE');
        }
        prepared.push({
          id: crypto.randomUUID(),
          projectId,
          name: filename,
          type: 'txt',
          mime: mimeForType('txt'),
          size: buffer.length,
          source: 'sample',
          sampleFile: filename,
          buffer,
          createdAt: new Date().toISOString(),
          parseStatus: 'pending',
          parseError: null,
          pageCount: 0,
          textLength: 0,
          title: textTools.titleFromName(filename)
        });
      }

      const papers = await persistPreparedUploads(project, prepared);
      sendJson(res, 200, {
        ok: true,
        added: papers.length,
        skipped: filenames.length - missing.length,
        papers: papers.map(publicPaper),
        project: exportTools.toClientProject(project)
      });
    });
    return;
  }

  if (subPath === 'analyze') {
    if (req.method !== 'POST') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '分析只支持 POST。');
      return;
    }
    return withProjectLock(projectId, async () => {
      const project = await store.getProject(projectId);
      try {
        const analyzed = await analyze.analyzeProject(project);
        sendJson(res, 200, exportTools.toClientProject(analyzed));
      } catch (error) {
        if (error instanceof analyze.AnalysisError) {
          if (!error.projectSaved && error.code !== 'NO_PAPERS') {
            await store.markProjectError(projectId, error.message).catch(() => {});
          }
          throw error;
        }
        await store.markProjectError(
          projectId,
          '分析过程中发生服务器异常；已完成的结果未被覆盖，请重试或查看服务端日志。'
        ).catch(() => {});
        throw error;
      }
    });
    return;
  }

  if (subPath === 'gaps') {
    if (req.method !== 'GET') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '缺口列表只支持 GET。');
      return;
    }
    const project = await store.getProject(projectId);
    const view = exportTools.toClientProject(project);
    sendJson(res, 200, {
      gaps: view.gaps,
      anchorFailedCount: view.counts.anchorFailedCount,
      run: view.run
    });
    return;
  }

  if (subPath === 'topics') {
    if (req.method !== 'GET') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '选题列表只支持 GET。');
      return;
    }
    const project = await store.getProject(projectId);
    const view = exportTools.toClientProject(project);
    sendJson(res, 200, {
      topics: view.topics,
      run: view.run
    });
    return;
  }

  if (subPath === 'export.md') {
    if (req.method !== 'GET') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', 'Markdown 导出只支持 GET。');
      return;
    }
    const project = await store.getProject(projectId);
    const markdown = exportTools.buildMarkdownExport(project);
    sendText(res, 200, markdown, 'text/markdown; charset=utf-8', {
      'Content-Disposition': `attachment; filename="litgap-${exportTools.safeFilename(project.id)}.md"`
    });
    return;
  }

  if (subPath === 'export.json') {
    if (req.method !== 'GET') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', 'JSON 导出只支持 GET。');
      return;
    }
    const project = await store.getProject(projectId);
    const json = exportTools.buildJsonExport(project);
    const body = JSON.stringify(json, null, 2);
    sendText(res, 200, body, 'application/json; charset=utf-8', {
      'Content-Disposition': `attachment; filename="litgap-${exportTools.safeFilename(project.id)}.json"`
    });
    return;
  }

  sendApiError(res, 404, 'NOT_FOUND', '未找到该 API。');
}

async function handleApi(req, res, pathname) {
  if (pathname === '/api/health') {
    handleHealth(req, res);
    return;
  }
  if (pathname === '/api/login') {
    await handleLogin(req, res);
    return;
  }

  const token = auth.getTokenFromRequest(req);
  const session = auth.getSession(token);
  if (!session) {
    sendApiError(res, 401, 'UNAUTHORIZED', '未登录或会话已过期，请重新登录。');
    return;
  }

  if (pathname === '/api/logout') {
    if (req.method !== 'POST') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '登出只支持 POST。');
      return;
    }
    auth.logout(token);
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearSessionCookie() });
    return;
  }

  if (pathname === '/api/password') {
    if (req.method !== 'POST') {
      sendApiError(res, 405, 'METHOD_NOT_ALLOWED', '修改口令只支持 POST。');
      return;
    }
    const body = await readJsonBody(req, 64 * 1024);
    const result = auth.changePassword(body.currentPassword, body.newPassword);
    if (!result.ok) {
      sendApiError(res, result.status, result.code, result.message);
      return;
    }
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearSessionCookie() });
    return;
  }

  if (pathname === '/api/projects') {
    await handleProjectsCollection(req, res);
    return;
  }

  if (pathname.startsWith('/api/projects/')) {
    const rest = pathname.slice('/api/projects/'.length);
    if (!rest) {
      sendApiError(res, 404, 'NOT_FOUND', '未找到该 API。');
      return;
    }
    const slash = rest.indexOf('/');
    const projectId = slash < 0 ? rest : rest.slice(0, slash);
    const subPath = slash < 0 ? '' : rest.slice(slash + 1);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(projectId)) {
      sendApiError(res, 404, 'PROJECT_NOT_FOUND', '项目不存在。');
      return;
    }
    await handleProject(req, res, projectId, subPath);
    return;
  }

  sendApiError(res, 404, 'NOT_FOUND', '未找到该 API。');
}

const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }]
]);

async function handleStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed');
    return;
  }
  const entry = STATIC_FILES.get(pathname);
  if (!entry) {
    sendText(res, 404, 'Not Found');
    return;
  }
  let body;
  try {
    body = await fs.readFile(path.join(config.paths.public, entry.file));
  } catch {
    sendText(res, 500, 'Static file unavailable');
    return;
  }
  applyHeaders(res, {
    'Content-Type': entry.type,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache'
  });
  res.writeHead(200);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

async function handleRequest(req, res) {
  let pathname;
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendApiError(res, 400, 'BAD_REQUEST', '请求地址无效。');
    return;
  }

  try {
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
    } else {
      await handleStatic(req, res, pathname);
    }
  } catch (error) {
    if (res.writableEnded) return;
    if (error instanceof HttpError) {
      sendApiError(res, error.status, error.code, error.message, error.details);
      return;
    }
    if (error instanceof store.StoreError) {
      sendApiError(res, error.status, error.code, error.message);
      return;
    }
    if (error instanceof analyze.AnalysisError) {
      sendApiError(res, error.status, error.code, error.message, error.details);
      return;
    }
    if (error instanceof exportTools.ExportError) {
      sendApiError(res, error.status, error.code, error.message);
      return;
    }
    console.error(`[${new Date().toISOString()}] Unhandled request error:`, error && error.stack ? error.stack : error);
    sendApiError(res, 500, 'INTERNAL_ERROR', '服务器内部错误，请稍后重试。');
  }
}

function createServer() {
  return http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      console.error('Request handler failure:', error);
      if (!res.writableEnded) {
        try {
          sendApiError(res, 500, 'INTERNAL_ERROR', '服务器内部错误，请稍后重试。');
        } catch {
          res.destroy();
        }
      }
    });
  });
}

async function start(options = {}) {
  await store.init();
  const host = options.host || config.host;
  const port = options.port === undefined ? config.port : options.port;
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  auth.pruneSessions();
  if (!process.env.MVP_PASSWORD) {
    console.warn('提示：未设置 MVP_PASSWORD，正在使用默认演示口令。请仅在本机或可信局域网使用。');
  }
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  console.log(`LitGap M1 已启动：http://${host}:${actualPort}`);
  console.log(`分析模式：${config.llm.configured ? 'LLM 已配置（调用失败会回退确定性结果）' : '确定性规则（未配置 LLM）'}`);
  return server;
}

if (require.main === module) {
  start().catch((error) => {
    console.error('启动失败：', error && error.stack ? error.stack : error);
    process.exitCode = 1;
  });
}

module.exports = {
  createServer,
  start,
  HttpError
};
