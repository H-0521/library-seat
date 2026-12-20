import { first, run } from './db.js';
import {
  ApiError,
  NAME_RE,
  STUDENT_ID_RE,
  cookie,
  hashPassword,
  json,
  normalizeEmail,
  parseCookies,
  randomToken,
  readJson,
  sha256Hex,
  validateEmail,
  validatePassword,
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
  const email = normalizeEmail(body.email);
  const password = String(body.password || '');

  if (!STUDENT_ID_RE.test(studentId)) {
    throw new ApiError(400, '学号需为 4-20 位字母、数字、下划线或短横线', 'INVALID_STUDENT_ID');
  }
  if (!name || name.length > 20 || !NAME_RE.test(name)) {
    throw new ApiError(400, '姓名只能包含中文、字母、数字、空格、点、短横线或·', 'INVALID_NAME');
  }
  validatePassword(password);
  if (phone.length > 20) {
    throw new ApiError(400, '手机号不能超过 20 个字符', 'INVALID_PHONE');
  }
  if (email) validateEmail(email);

  const exists = await first(
    env,
    'SELECT 1 AS x FROM student WHERE student_id = ?',
    studentId,
  );
  if (exists) throw new ApiError(409, '该学号已注册', 'STUDENT_EXISTS');
  if (email) {
    const emailExists = await first(
      env,
      'SELECT 1 AS x FROM student WHERE email = ?',
      email,
    );
    if (emailExists) throw new ApiError(409, '该邮箱已被其他账号使用', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(password);
  try {
    await run(
      env,
      'INSERT INTO student(student_id, student_name, password_hash, phone, email) VALUES (?,?,?,?,?)',
      studentId,
      name,
      passwordHash,
      phone || null,
      email || null,
    );
  } catch (e) {
    if (String(e.message || '').includes('student.email')) {
      throw new ApiError(409, '该邮箱已被其他账号使用', 'EMAIL_EXISTS');
    }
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

export async function changePassword(request, env) {
  const auth = await requireAuth(request, env);
  const body = await readJson(request);
  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');
  if (!currentPassword) {
    throw new ApiError(400, '请输入当前密码', 'INVALID_PASSWORD');
  }
  validatePassword(newPassword);
  if (currentPassword === newPassword) {
    throw new ApiError(400, '新密码不能与当前密码相同', 'SAME_PASSWORD');
  }

  let row;
  if (auth.type === 'admin') {
    row = await first(env, 'SELECT password_hash FROM admin WHERE admin_id = ?', Number(auth.id));
  } else {
    row = await first(env, 'SELECT password_hash FROM student WHERE student_id = ?', auth.id);
  }
  if (!row) throw new ApiError(401, '未登录');
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw new ApiError(400, '当前密码不正确', 'WRONG_PASSWORD');
  }

  const passwordHash = await hashPassword(newPassword);
  if (auth.type === 'admin') {
    await run(env, 'UPDATE admin SET password_hash = ? WHERE admin_id = ?', passwordHash, Number(auth.id));
  } else {
    await run(env, 'UPDATE student SET password_hash = ? WHERE student_id = ?', passwordHash, auth.id);
  }

  // 修改成功后轮换会话，其他设备上的旧会话全部失效
  await run(
    env,
    'DELETE FROM session WHERE user_type = ? AND user_id = ?',
    auth.type,
    String(auth.id),
  );
  const session = await createSession(env, auth.type, auth.id, request);
  return json({ ok: true }, 200, { 'Set-Cookie': session.cookie });
}

export async function me(request, env) {
  const auth = await getAuth(request, env);
  if (!auth) throw new ApiError(401, '未登录');
  const row = auth.type === 'admin'
    ? await first(env, 'SELECT email FROM admin WHERE admin_id = ?', Number(auth.id))
    : await first(env, 'SELECT email FROM student WHERE student_id = ?', auth.id);
  return json({
    username: auth.type === 'admin' ? `adm:${auth.id}` : auth.id,
    admin: auth.type === 'admin',
    email: row?.email || null,
  });
}

export async function updateEmail(request, env) {
  const auth = await requireAuth(request, env);
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const currentPassword = String(body.currentPassword || '');
  validateEmail(email);
  if (!currentPassword) {
    throw new ApiError(400, '请输入当前密码', 'INVALID_PASSWORD');
  }

  let row;
  if (auth.type === 'admin') {
    row = await first(env, 'SELECT password_hash FROM admin WHERE admin_id = ?', Number(auth.id));
  } else {
    row = await first(env, 'SELECT password_hash FROM student WHERE student_id = ?', auth.id);
  }
  if (!row) throw new ApiError(401, '未登录');
  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    throw new ApiError(400, '当前密码不正确', 'WRONG_PASSWORD');
  }

  const table = auth.type === 'admin' ? 'admin' : 'student';
  const key = auth.type === 'admin' ? 'admin_id' : 'student_id';
  const id = auth.type === 'admin' ? Number(auth.id) : auth.id;
  const duplicate = await first(
    env,
    `SELECT 1 AS x FROM ${table} WHERE email = ? AND ${key} <> ?`,
    email,
    id,
  );
  if (duplicate) throw new ApiError(409, '该邮箱已被其他账号使用', 'EMAIL_EXISTS');

  await run(env, `UPDATE ${table} SET email = ? WHERE ${key} = ?`, email, id);
  await run(
    env,
    'DELETE FROM password_reset WHERE user_type = ? AND user_id = ?',
    auth.type,
    String(auth.id),
  );
  return json({ ok: true, email });
}

async function sendEmail(env, payload) {
  const response = await fetch(env.EMAIL_FUNCTION_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Email-Secret': env.EMAIL_SHARED_SECRET,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`email service ${response.status}: ${detail.slice(0, 200)}`);
  }
}

export async function forgotPassword(request, env) {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  validateEmail(email);
  if (!env.EMAIL_FUNCTION_URL || !env.EMAIL_SHARED_SECRET) {
    throw new ApiError(503, '邮件服务未配置', 'EMAIL_NOT_CONFIGURED');
  }

  const now = Date.now();
  await run(env, 'DELETE FROM password_reset WHERE expires_at <= ?', now);
  const recent = await first(
    env,
    'SELECT 1 AS x FROM password_reset WHERE email = ? AND created_at > ?',
    email,
    now - 60_000,
  );
  if (recent) return json({ ok: true });

  let userType = null;
  let userId = null;
  const student = await first(
    env,
    'SELECT student_id AS id FROM student WHERE email = ?',
    email,
  );
  if (student) {
    userType = 'student';
    userId = String(student.id);
  } else {
    const admin = await first(
      env,
      'SELECT admin_id AS id FROM admin WHERE email = ?',
      email,
    );
    if (admin) {
      userType = 'admin';
      userId = String(admin.id);
    }
  }
  // 不暴露邮箱是否存在
  if (!userType) return json({ ok: true });

  const baseUrl = String(env.APP_PUBLIC_URL || '').replace(/\/+$/, '');
  if (!baseUrl) throw new ApiError(503, '站点地址未配置', 'APP_URL_NOT_CONFIGURED');

  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const resetUrl = `${baseUrl}/reset-password.html?token=${encodeURIComponent(token)}`;
  await run(
    env,
    'DELETE FROM password_reset WHERE user_type = ? AND user_id = ?',
    userType,
    userId,
  );
  await run(
    env,
    `INSERT INTO password_reset(token_hash, user_type, user_id, email, created_at, expires_at)
     VALUES (?,?,?,?,?,?)`,
    tokenHash,
    userType,
    userId,
    email,
    now,
    now + 15 * 60 * 1000,
  );

  try {
    await sendEmail(env, {
      to: email,
      subject: '图书馆座位预约系统 - 重置密码',
      text: [
        '你正在重置图书馆座位预约系统的密码。',
        '',
        '请点击下面的链接（15 分钟内有效，只能使用一次）：',
        resetUrl,
        '',
        '如果这不是你本人操作，请忽略这封邮件。',
      ].join('\n'),
    });
  } catch (error) {
    console.error('send reset email failed', error);
    await run(env, 'DELETE FROM password_reset WHERE token_hash = ?', tokenHash);
    throw new ApiError(502, '邮件发送失败，请稍后重试', 'EMAIL_SEND_FAILED');
  }

  return json({ ok: true });
}

export async function resetPassword(request, env) {
  const body = await readJson(request);
  const token = String(body.token || '').trim();
  const newPassword = String(body.newPassword || '');
  if (!token) throw new ApiError(400, '重置链接无效', 'INVALID_RESET_TOKEN');
  validatePassword(newPassword);

  const tokenHash = await sha256Hex(token);
  const row = await first(
    env,
    'SELECT * FROM password_reset WHERE token_hash = ?',
    tokenHash,
  );
  if (!row || Number(row.expires_at) <= Date.now()) {
    if (row) await run(env, 'DELETE FROM password_reset WHERE token_hash = ?', tokenHash);
    throw new ApiError(400, '重置链接无效或已过期', 'INVALID_RESET_TOKEN');
  }

  const passwordHash = await hashPassword(newPassword);
  const deleted = await run(
    env,
    'DELETE FROM password_reset WHERE token_hash = ?',
    tokenHash,
  );
  if (!deleted?.meta?.changes) {
    throw new ApiError(400, '重置链接无效或已过期', 'INVALID_RESET_TOKEN');
  }

  if (row.user_type === 'admin') {
    await run(
      env,
      'UPDATE admin SET password_hash = ? WHERE admin_id = ?',
      passwordHash,
      Number(row.user_id),
    );
  } else {
    await run(
      env,
      'UPDATE student SET password_hash = ? WHERE student_id = ?',
      passwordHash,
      String(row.user_id),
    );
  }
  await run(
    env,
    'DELETE FROM session WHERE user_type = ? AND user_id = ?',
    row.user_type,
    String(row.user_id),
  );
  await run(
    env,
    'DELETE FROM password_reset WHERE user_type = ? AND user_id = ?',
    row.user_type,
    String(row.user_id),
  );
  return json({ ok: true });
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
