'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('./config');

class StoreError extends Error {
  constructor(message, status = 500, code = 'STORE_ERROR') {
    super(message);
    this.name = 'StoreError';
    this.status = status;
    this.code = code;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function assertProjectId(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) {
    throw new StoreError('项目 ID 无效。', 400, 'INVALID_PROJECT_ID');
  }
  return id;
}

function projectPath(id) {
  return path.join(config.paths.projects, `${assertProjectId(id)}.json`);
}

function uploadDirectory(projectId) {
  return path.join(config.paths.uploads, assertProjectId(projectId));
}

async function init() {
  await fs.mkdir(config.paths.data, { recursive: true });
  await fs.mkdir(config.paths.projects, { recursive: true });
  await fs.mkdir(config.paths.uploads, { recursive: true });
}

async function atomicWriteJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value), 'utf8');
  try {
    await fs.rename(temporary, filePath);
  } catch (error) {
    if (process.platform === 'win32' && ['EEXIST', 'EPERM'].includes(error.code)) {
      await fs.rm(filePath, { force: true });
      await fs.rename(temporary, filePath);
      return;
    }
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function createProject({ name, topic }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new StoreError('项目名称不能为空。', 400, 'INVALID_PROJECT_NAME');
  if (cleanName.length > 120) throw new StoreError('项目名称不能超过 120 个字符。', 400, 'INVALID_PROJECT_NAME');
  const cleanTopic = String(topic || '').trim();
  if (cleanTopic.length > 1000) throw new StoreError('研究主题不能超过 1000 个字符。', 400, 'INVALID_TOPIC');

  const timestamp = nowIso();
  const project = {
    id: crypto.randomUUID(),
    name: cleanName,
    topic: cleanTopic,
    createdAt: timestamp,
    updatedAt: timestamp,
    status: 'created',
    lastError: null,
    resultsStale: false,
    papers: [],
    evidence: [],
    gaps: [],
    topics: [],
    run: null
  };
  await atomicWriteJson(projectPath(project.id), project);
  return project;
}

async function getProject(id) {
  const filePath = projectPath(id);
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new StoreError('项目不存在。', 404, 'PROJECT_NOT_FOUND');
    throw new StoreError('读取项目失败。', 500, 'PROJECT_READ_FAILED');
  }

  try {
    const project = JSON.parse(raw);
    if (!project || typeof project !== 'object' || project.id !== id) {
      throw new Error('结构不匹配');
    }
    project.papers = Array.isArray(project.papers) ? project.papers : [];
    project.evidence = Array.isArray(project.evidence) ? project.evidence : [];
    project.gaps = Array.isArray(project.gaps) ? project.gaps : [];
    project.topics = Array.isArray(project.topics) ? project.topics : [];
    return project;
  } catch {
    throw new StoreError('项目数据损坏，无法读取。', 500, 'PROJECT_CORRUPT');
  }
}

async function saveProject(project) {
  if (!project || typeof project !== 'object' || !project.id) {
    throw new StoreError('项目数据无效。', 400, 'INVALID_PROJECT');
  }
  project.updatedAt = nowIso();
  await atomicWriteJson(projectPath(project.id), project);
  return project;
}

async function markProjectError(id, message) {
  const project = await getProject(id);
  project.status = 'error';
  project.lastError = String(message || '分析失败。');
  await saveProject(project);
  return project;
}

async function listProjects() {
  let entries;
  try {
    entries = await fs.readdir(config.paths.projects, { withFileTypes: true });
  } catch (error) {
    throw new StoreError('无法读取项目目录。', 500, 'PROJECT_LIST_FAILED');
  }

  const summaries = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -5);
    try {
      const project = await getProject(id);
      const parsedCount = project.papers.filter((paper) => paper.parseStatus === 'parsed').length;
      summaries.push({
        id: project.id,
        name: project.name,
        topic: project.topic,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        status: project.status,
        paperCount: project.papers.length,
        parsedPaperCount: parsedCount,
        evidenceCount: project.evidence.length,
        anchoredEvidenceCount: project.evidence.filter((item) => item.anchorStatus === 'anchored').length,
        gapCount: project.gaps.length,
        topicCount: project.topics.length,
        durationMs: project.run ? project.run.durationMs : null,
        mode: project.run ? project.run.mode : null,
        lastError: project.lastError || null
      });
    } catch {
      // A damaged project should not prevent the rest of the list from loading.
    }
  }

  return summaries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

async function deleteProject(id) {
  assertProjectId(id);
  await getProject(id);
  const uploads = uploadDirectory(id);
  try {
    await fs.rm(uploads, { recursive: true, force: true });
  } catch (error) {
    throw new StoreError('删除项目文件失败，请重试。', 500, 'PROJECT_DELETE_FAILED');
  }
  try {
    await fs.unlink(projectPath(id));
  } catch (error) {
    throw new StoreError('删除项目记录失败，请重试。', 500, 'PROJECT_DELETE_FAILED');
  }
}

async function saveUploadedFile(projectId, paperId, extension, buffer) {
  const safeExtension = String(extension || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!['pdf', 'txt', 'md'].includes(safeExtension)) {
    throw new StoreError('不支持的文件扩展名。', 415, 'UNSUPPORTED_FILE_TYPE');
  }
  const directory = uploadDirectory(projectId);
  await fs.mkdir(directory, { recursive: true });
  const filename = `${String(paperId).replace(/[^a-zA-Z0-9_-]/g, '')}.${safeExtension}`;
  const absolutePath = path.join(directory, filename);
  await fs.writeFile(absolutePath, buffer);
  return `uploads/${projectId}/${filename}`;
}

async function removeUploadedFile(relativePath) {
  if (!relativePath) return;
  try {
    await fs.unlink(resolveDataPath(relativePath));
  } catch {
    // Best effort cleanup after a failed save.
  }
}

function resolveDataPath(relativePath) {
  const unresolved = path.resolve(config.paths.data, String(relativePath || ''));
  const root = path.resolve(config.paths.data);
  if (unresolved !== root && !unresolved.startsWith(`${root}${path.sep}`)) {
    throw new StoreError('文件路径越界。', 400, 'INVALID_FILE_PATH');
  }
  return unresolved;
}

async function readPaperFile(relativePath) {
  if (!relativePath) {
    throw new StoreError('文献缺少原始文件路径。', 422, 'PAPER_FILE_MISSING');
  }
  const filePath = resolveDataPath(relativePath);
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new StoreError('原始文献文件不存在，请重新导入。', 422, 'PAPER_FILE_MISSING');
    }
    throw new StoreError('读取原始文献文件失败。', 500, 'PAPER_FILE_READ_FAILED');
  }
}

async function listSampleFiles() {
  let entries;
  try {
    entries = await fs.readdir(config.paths.sample, { withFileTypes: true });
  } catch {
    throw new StoreError('示例语料目录不存在或不可读。', 500, 'SAMPLE_UNAVAILABLE');
  }
  return entries
    .filter((entry) => entry.isFile() && /\.txt$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

async function readSampleFile(filename) {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    throw new StoreError('示例文件名无效。', 400, 'INVALID_SAMPLE_FILE');
  }
  const filePath = path.join(config.paths.sample, filename);
  return fs.readFile(filePath);
}

module.exports = {
  StoreError,
  init,
  createProject,
  getProject,
  saveProject,
  markProjectError,
  listProjects,
  deleteProject,
  saveUploadedFile,
  removeUploadedFile,
  readPaperFile,
  listSampleFiles,
  readSampleFile,
  nowIso
};
