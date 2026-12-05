'use strict';

const crypto = require('node:crypto');
const config = require('./config');

const COOKIE_NAME = 'litgap_session';
const sessions = new Map();
const loginAttempts = new Map();
let passwordDigest = crypto.createHash('sha256').update(config.password, 'utf8').digest();

function digest(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest();
}

function passwordMatches(candidate) {
  if (typeof candidate !== 'string') return false;
  const candidateDigest = digest(candidate);
  return crypto.timingSafeEqual(candidateDigest, passwordDigest);
}

function changePassword(currentPassword, newPassword) {
  if (!passwordMatches(currentPassword)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_PASSWORD',
      message: '当前口令错误。'
    };
  }
  if (typeof newPassword !== 'string' || newPassword.length < 4) {
    return {
      ok: false,
      status: 400,
      code: 'NEW_PASSWORD_TOO_SHORT',
      message: '新口令至少需要 4 个字符。'
    };
  }

  passwordDigest = digest(newPassword);
  clearAllSessions();
  return { ok: true };
}

function clearAllSessions() {
  sessions.clear();
}

function pruneAttempts(now) {
  for (const [key, value] of loginAttempts) {
    const expiry = Math.max(value.windowStart + config.loginWindowMs, value.lockedUntil || 0);
    if (expiry < now) loginAttempts.delete(key);
  }
}

function checkLogin(ip, password) {
  const now = Date.now();
  pruneAttempts(now);
  const key = String(ip || 'unknown');
  const current = loginAttempts.get(key);

  if (current && current.lockedUntil && current.lockedUntil > now) {
    return {
      ok: false,
      status: 429,
      code: 'LOGIN_LOCKED',
      message: '口令错误次数过多，请稍后再试。',
      retryAfterSeconds: Math.ceil((current.lockedUntil - now) / 1000)
    };
  }

  if (passwordMatches(password)) {
    loginAttempts.delete(key);
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + config.sessionTtlMs;
    sessions.set(token, { createdAt: now, expiresAt });
    return { ok: true, token, expiresAt };
  }

  let next;
  if (current && now - current.windowStart <= config.loginWindowMs) {
    next = { count: current.count + 1, windowStart: current.windowStart, lockedUntil: 0 };
  } else {
    next = { count: 1, windowStart: now, lockedUntil: 0 };
  }

  if (next.count >= config.loginMaxFailures) {
    next.lockedUntil = now + config.loginLockMs;
    loginAttempts.set(key, next);
    return {
      ok: false,
      status: 429,
      code: 'LOGIN_LOCKED',
      message: '连续 5 次口令错误，登录已锁定 5 分钟。',
      retryAfterSeconds: Math.ceil(config.loginLockMs / 1000)
    };
  }

  loginAttempts.set(key, next);
  return {
    ok: false,
    status: 401,
    code: 'INVALID_PASSWORD',
    message: '口令错误。',
    attemptsRemaining: Math.max(0, config.loginMaxFailures - next.count)
  };
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function getTokenFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

function getSession(token) {
  if (!token) return null;
  const record = sessions.get(token);
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { ...record, token };
}

function getRequestSession(req) {
  return getSession(getTokenFromRequest(req));
}

function logout(token) {
  if (token) sessions.delete(token);
}

function sessionCookie(token, expiresAt) {
  const maxAge = Math.max(1, Math.floor((expiresAt - Date.now()) / 1000));
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function pruneSessions(now = Date.now()) {
  for (const [token, record] of sessions) {
    if (record.expiresAt <= now) sessions.delete(token);
  }
}

module.exports = {
  COOKIE_NAME,
  checkLogin,
  passwordMatches,
  changePassword,
  clearAllSessions,
  getTokenFromRequest,
  getSession,
  getRequestSession,
  logout,
  sessionCookie,
  clearSessionCookie,
  parseCookies,
  pruneSessions
};
