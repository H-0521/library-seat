import { all, first, lastId, run } from './db.js';
import { requireAdmin } from './auth.js';
import { runViolationJob } from './cron.js';
import { ApiError, json } from './util.js';

export async function listSeats(request, env) {
  await requireAdmin(request, env);
  const seats = await all(
    env,
    'SELECT * FROM seat ORDER BY floor, area, seat_number',
  );
  return json({ seats });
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

export async function listReservations(request, env) {
  await requireAdmin(request, env);
  const reservations = await all(
    env,
    `SELECT r.*, st.student_name, s.floor, s.area, s.seat_number
       FROM reservation r
       JOIN student st ON st.student_id = r.student_id
       JOIN seat s ON s.seat_id = r.seat_id
      ORDER BY r.reserve_date DESC, r.start_time DESC`,
  );
  return json({ reservations });
}

export async function runViolations(request, env) {
  await requireAdmin(request, env);
  const count = await runViolationJob(env);
  return json({ count });
}

export async function listViolations(request, env) {
  await requireAdmin(request, env);
  const violations = await all(
    env,
    `SELECT v.*, st.student_name
       FROM violation v
       JOIN student st ON st.student_id = v.student_id
      ORDER BY v.violation_time DESC`,
  );
  return json({ violations });
}
