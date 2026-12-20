export class ApiError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, '请求体不是有效 JSON', 'INVALID_JSON');
  }
}

export function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function cookie(name, value, { httpOnly = true, secure = false, maxAge = 0 } = {}) {
  let s = `${name}=${value}; Path=/; SameSite=Lax`;
  if (httpOnly) s += '; HttpOnly';
  if (secure) s += '; Secure';
  if (maxAge) s += `; Max-Age=${maxAge}`;
  return s;
}

export function randomToken(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  let binary = '';
  for (const b of a) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const PBKDF2_ITERATIONS = 10000;

function binaryToBytes(binary) {
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function bytesToBinary(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}

async function derivePassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${btoa(bytesToBinary(salt))}$${btoa(bytesToBinary(hash))}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1000) return false;
  let salt;
  let expected;
  try {
    salt = binaryToBytes(atob(parts[2]));
    expected = binaryToBytes(atob(parts[3]));
  } catch {
    return false;
  }
  const actual = await derivePassword(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export function shanghaiNow() {
  const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
    epoch: Date.now(),
  };
}

export function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '');
}

export function parseDateTime(date, time) {
  const ms = Date.parse(`${date}T${time}:00+08:00`);
  if (Number.isNaN(ms)) throw new ApiError(400, '日期或时间格式错误', 'INVALID_TIME');
  return ms;
}

export function validateRange(date, start, end) {
  if (!date || !start || !end) {
    throw new ApiError(400, '日期、开始时间和结束时间不能为空', 'INVALID_TIME');
  }
  if (!isValidDate(date) || !isValidTime(start) || !isValidTime(end)) {
    throw new ApiError(400, '日期或时间格式错误', 'INVALID_TIME');
  }
  if (end <= start) {
    throw new ApiError(400, '结束时间必须晚于开始时间', 'INVALID_TIME');
  }
}

export const STUDENT_ID_RE = /^[A-Za-z0-9_-]{4,20}$/;
export const NAME_RE = /^[\p{L}\p{N}·.' -]{1,20}$/u;

export function validatePassword(password) {
  if (password.length < 6 || password.length > 32) {
    throw new ApiError(400, '密码长度需为 6-32 位', 'INVALID_PASSWORD');
  }
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function validateEmail(email) {
  if (!EMAIL_RE.test(email) || email.length > 254) {
    throw new ApiError(400, '邮箱格式不正确', 'INVALID_EMAIL');
  }
}

export function toInt(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}
