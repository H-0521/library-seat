import { first, run } from './db.js';
import {
  ApiError,
  NAME_RE,
  STUDENT_ID_RE,
  cookie,
  hashPassword,
  json,
  parseCookies,
  randomToken,
  readJson,
  sha256Hex,
  verifyPassword,
} from './util.js';

const SESSION_COOKIE = 'SESSION';
const CSRF_COOKIE = 'XSRF-TOKEN';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function isSecure(request) {
  return new URL(request.url).protocol === 'https:';
}

export function csrfCheck(request) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const cookies = parseCookies(request);
  const cookieToken = cookies[CSRF_COOKIE];
  const headerToken = request.headers.get('X-XSRF-TOKEN');
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    throw new ApiError(403, 'CSRF token 校验失败', 'CSRF_FAILED');
  }
}

export function csrf(request) {
  const token = parseCookies(request)[CSRF_COOKIE] || randomToken(24);
  return json({ token }, 200, {
    'Set-Cookie': cookie(CSRF_COOKIE, token, {
      httpOnly: false,
      secure: isSecure(request),
      maxAge: SESSION_TTL_SECONDS,
    }),
  });
}

export async function createSession(env, type, id, request) {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  await run(env, 'DELETE FROM session WHERE expires_at <= ?', Date.now());
  await run(
    env,
    'INSERT INTO session(token_hash, user_type, user_id, expires_at) VALUES (?,?,?,?)',
    tokenHash,
    type,
    String(id),
    expiresAt,
  );
  return {
    token,
    cookie: cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isSecure(request),
      maxAge: SESSION_TTL_SECONDS,
    }),
  };
}

export async function getAuth(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await first(
    env,
    'SELECT user_type, user_id, expires_at FROM session WHERE token_hash = ?',
    tokenHash,
  );
  if (!row) return null;
  if (Number(row.expires_at) <= Date.now()) {
    await run(env, 'DELETE FROM session WHERE token_hash = ?', tokenHash);
    return null;
  }
  return { type: row.user_type, id: String(row.user_id) };
}

export async function requireAuth(request, env) {
  const auth = await getAuth(request, env);
  if (!auth) throw new ApiError(401, '未登录');
  return auth;
}

export async function requireAdmin(request, env) {
  const auth = await requireAuth(request, env);
  if (auth.type !== 'admin') throw new ApiError(403, '需要管理员权限', 'FORBIDDEN');
  return auth;
}

export async function login(request, env) {
  const body = await readJson(request);
  const role = String(body.role || '');
  const id = String(body.id || '').trim();
  const password = String(body.password || '');
  if (!id || !password || !['student', 'admin'].includes(role)) {
    throw new ApiError(400, '请填写角色、账号和密码', 'INVALID_LOGIN');
  }

  let row;
  if (role === 'admin') {
    const adminId = Number(id);
    if (!Number.isSafeInteger(adminId)) throw new ApiError(401, '账号或密码错误');
    row = await first(env, 'SELECT * FROM admin WHERE admin_id = ?', adminId);
  } else {
    row = await first(env, 'SELECT * FROM student WHERE student_id = ?', id);
  }

  const ok = row ? await verifyPassword(password, row.password_hash) : false;
  if (!ok) throw new ApiError(401, '账号或密码错误');

  const session = await createSession(env, role, id, request);
  return json(
    { id, role, admin: role === 'admin' },
    200,
    { 'Set-Cookie': session.cookie },
  );
}

export async function register(request, env) {
  if (String(env.APP_REGISTRATION_ENABLED || 'true') === 'false') {
    throw new ApiError(403, '当前未开放注册', 'REGISTRATION_DISABLED');
  }
  const body = await readJson(request);

  const studentId = String(body.studentId || '').trim();
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').trim();
  const password = String(body.password || '');

  if (!STUDENT_ID_RE.test(studentId)) {
    throw new ApiError(400, '学号需为 4-20 位字母、数字、下划线或短横线', 'INVALID_STUDENT_ID');
  }
  if (!name || name.length > 20 || !NAME_RE.test(name)) {
    throw new ApiError(400, '姓名只能包含中文、字母、数字、空格、点、短横线或·', 'INVALID_NAME');
  }
  if (password.length < 6 || password.length > 32) {
    throw new ApiError(400, '密码长度需为 6-32 位', 'INVALID_PASSWORD');
  }
  if (phone.length > 20) {
    throw new ApiError(400, '手机号不能超过 20 个字符', 'INVALID_PHONE');
  }

  const exists = await first(
    env,
    'SELECT 1 AS x FROM student WHERE student_id = ?',
    studentId,
  );
  if (exists) throw new ApiError(409, '该学号已注册', 'STUDENT_EXISTS');

  const passwordHash = await hashPassword(password);
  try {
    await run(
      env,
      'INSERT INTO student(student_id, student_name, password_hash, phone) VALUES (?,?,?,?)',
      studentId,
      name,
      passwordHash,
      phone || null,
    );
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) {
      throw new ApiError(409, '该学号已注册', 'STUDENT_EXISTS');
    }
    throw e;
  }

  const session = await createSession(env, 'student', studentId, request);
  return json(
    { id: studentId, name, admin: false },
    200,
    { 'Set-Cookie': session.cookie },
  );
}

export async function me(request, env) {
  const auth = await getAuth(request, env);
  if (!auth) throw new ApiError(401, '未登录');
  return json({
    username: auth.type === 'admin' ? `adm:${auth.id}` : auth.id,
    admin: auth.type === 'admin',
  });
}

export async function logout(request, env) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const tokenHash = await sha256Hex(token);
    await run(env, 'DELETE FROM session WHERE token_hash = ?', tokenHash);
  }
  return json({ ok: true }, 200, {
    'Set-Cookie': cookie(SESSION_COOKIE, '', {
      httpOnly: true,
      secure: isSecure(request),
      maxAge: 1,
    }),
  });
}

export async function resolvePatron(env, auth, requestedStudentId) {
  const requested = requestedStudentId == null ? '' : String(requestedStudentId).trim();
  if (auth.type !== 'admin') {
    if (requested && requested !== auth.id) {
      throw new ApiError(403, '学生只能为自己订座', 'FORBIDDEN');
    }
    return auth.id;
  }
  if (!requested) {
    throw new ApiError(400, '管理员替订时须指定 studentId', 'MISSING_STUDENT');
  }
  const row = await first(
    env,
    'SELECT student_id FROM student WHERE student_id = ?',
    requested,
  );
  if (!row) throw new ApiError(404, '学生不存在', 'STUDENT_NOT_FOUND');
  return requested;
}

export { SESSION_COOKIE };
