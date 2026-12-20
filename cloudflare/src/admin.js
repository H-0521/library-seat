import { all, first, lastId, run } from './db.js';
import { requireAdmin } from './auth.js';
import { runViolationJob } from './cron.js';
import {
  ApiError,
  STUDENT_ID_RE,
  hashPassword,
  json,
  readJson,
  validatePassword,
} from './util.js';

async function getSeats(env) {
  return all(env, 'SELECT * FROM seat ORDER BY floor, area, seat_number');
}

async function getReservations(env) {
  return all(
    env,
    `SELECT r.*, st.student_name, s.floor, s.area, s.seat_number
       FROM reservation r
       JOIN student st ON st.student_id = r.student_id
       JOIN seat s ON s.seat_id = r.seat_id
      ORDER BY r.reserve_date DESC, r.start_time DESC`,
  );
}

async function getViolations(env) {
  return all(
    env,
    `SELECT v.*, st.student_name
       FROM violation v
       JOIN student st ON st.student_id = v.student_id
      ORDER BY v.violation_time DESC`,
  );
}

export async function overview(request, env) {
  const auth = await requireAdmin(request, env);
  const [seats, reservations, violations, admin] = await Promise.all([
    getSeats(env),
    getReservations(env),
    getViolations(env),
    first(env, 'SELECT email FROM admin WHERE admin_id = ?', Number(auth.id)),
  ]);
  return json({
    seats,
    reservations,
    violations,
    me: { username: `adm:${auth.id}`, email: admin?.email || null },
  });
}

export async function listSeats(request, env) {
  await requireAdmin(request, env);
  return json({ seats: await getSeats(env) });
}

export async function addSeat(request, env) {
  await requireAdmin(request, env);
  const body = await request.json().catch(() => {
    throw new ApiError(400, '请求体不是有效 JSON', 'INVALID_JSON');
  });
  const floor = String(body.floor || '').trim();
  const area = String(body.area || '').trim();
  const seatNumber = String(body.seatNumber || '').trim();
  if (!floor || !area || !seatNumber || floor.length > 20 || area.length > 30 || seatNumber.length > 20) {
    throw new ApiError(400, '楼层、区域、座位编号不能为空且长度不能超限', 'INVALID_SEAT');
  }
  let id;
  try {
    const result = await run(
      env,
      'INSERT INTO seat(floor, area, seat_number) VALUES (?,?,?)',
      floor,
      area,
      seatNumber,
    );
    id = lastId(result);
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) {
      throw new ApiError(409, '该座位已存在', 'SEAT_EXISTS');
    }
    throw e;
  }
  const seat = await first(env, 'SELECT * FROM seat WHERE seat_id = ?', id);
  return json({ seat }, 201);
}

export async function setSeatStatus(request, env, id) {
  await requireAdmin(request, env);
  const body = await request.json().catch(() => {
    throw new ApiError(400, '请求体不是有效 JSON', 'INVALID_JSON');
  });
  const status = String(body.status || '');
  if (!['ACTIVE', 'DISABLED'].includes(status)) {
    throw new ApiError(400, '座位状态无效', 'INVALID_STATUS');
  }
  const result = await run(
    env,
    'UPDATE seat SET seat_status = ? WHERE seat_id = ?',
    status,
    id,
  );
  if (!result?.meta?.changes) throw new ApiError(404, '座位不存在', 'SEAT_NOT_FOUND');
  const seat = await first(env, 'SELECT * FROM seat WHERE seat_id = ?', id);
  return json({ seat });
}

export async function resetStudentPassword(request, env) {
  await requireAdmin(request, env);
  const body = await readJson(request);
  const studentId = String(body.studentId || '').trim();
  const newPassword = String(body.newPassword || '');
  if (!STUDENT_ID_RE.test(studentId)) {
    throw new ApiError(400, '学号格式错误', 'INVALID_STUDENT_ID');
  }
  validatePassword(newPassword);

  const student = await first(
    env,
    'SELECT student_id, student_name FROM student WHERE student_id = ?',
    studentId,
  );
  if (!student) throw new ApiError(404, '学生不存在', 'STUDENT_NOT_FOUND');

  const passwordHash = await hashPassword(newPassword);
  await run(env, 'UPDATE student SET password_hash = ? WHERE student_id = ?', passwordHash, studentId);
  await run(
    env,
    "DELETE FROM session WHERE user_type = 'student' AND user_id = ?",
    studentId,
  );
  return json({ ok: true, studentId });
}

export async function listReservations(request, env) {
  await requireAdmin(request, env);
  return json({ reservations: await getReservations(env) });
}

export async function runViolations(request, env) {
  await requireAdmin(request, env);
  const count = await runViolationJob(env);
  return json({ count });
}

export async function listViolations(request, env) {
  await requireAdmin(request, env);
  return json({ violations: await getViolations(env) });
}
