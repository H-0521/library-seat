import { all, first, lastId, run } from './db.js';
import { requireAuth, resolvePatron } from './auth.js';
import { runViolationJob } from './cron.js';
import {
  ApiError,
  json,
  parseDateTime,
  validateRange,
} from './util.js';

function seatIdFrom(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new ApiError(400, '座位 ID 无效', 'INVALID_SEAT');
  }
  return n;
}

async function loadReservation(env, id) {
  return first(env, 'SELECT * FROM reservation WHERE reservation_id = ?', id);
}

export async function available(request, env) {
  await requireAuth(request, env);
  const url = new URL(request.url);
  const date = url.searchParams.get('date') || '';
  const start = url.searchParams.get('start') || '';
  const end = url.searchParams.get('end') || '';
  validateRange(date, start, end);

  const seats = await all(
    env,
    `SELECT s.seat_id, s.floor, s.area, s.seat_number
       FROM seat s
      WHERE s.seat_status = 'ACTIVE'
        AND NOT EXISTS (
          SELECT 1 FROM reservation r
           WHERE r.seat_id = s.seat_id
             AND r.reserve_date = ?
             AND r.reservation_status IN ('PENDING','IN_USE')
             AND r.start_time < ?
             AND r.end_time > ?
        )
      ORDER BY s.floor, s.area, s.seat_number`,
    date,
    end,
    start,
  );
  return json({ seats });
}

export async function reserve(request, env) {
  const auth = await requireAuth(request, env);
  const body = await request.json().catch(() => {
    throw new ApiError(400, '请求体不是有效 JSON', 'INVALID_JSON');
  });
  const patron = await resolvePatron(env, auth, body.studentId);
  const seatId = seatIdFrom(body.seatId);
  const date = String(body.date || '');
  const start = String(body.start || '');
  const end = String(body.end || '');
  validateRange(date, start, end);
  if (parseDateTime(date, start) <= Date.now()) {
    throw new ApiError(400, '不能预约已经开始的时间段', 'TIME_PASSED');
  }

  const seat = await first(env, 'SELECT seat_status FROM seat WHERE seat_id = ?', seatId);
  if (!seat || seat.seat_status !== 'ACTIVE') {
    throw new ApiError(409, '座位不可用', 'SEAT_INVALID');
  }

  const self = await first(
    env,
    `SELECT count(*) AS c FROM reservation
      WHERE student_id = ? AND reserve_date = ?
        AND reservation_status IN ('PENDING','IN_USE')
        AND start_time < ? AND end_time > ?`,
    patron,
    date,
    end,
    start,
  );
  if (Number(self?.c || 0) > 0) {
    throw new ApiError(409, '您在该时段已有预约', 'SELF_TAKEN');
  }

  const taken = await first(
    env,
    `SELECT count(*) AS c FROM reservation
      WHERE seat_id = ? AND reserve_date = ?
        AND reservation_status IN ('PENDING','IN_USE')
        AND start_time < ? AND end_time > ?`,
    seatId,
    date,
    end,
    start,
  );
  if (Number(taken?.c || 0) > 0) {
    throw new ApiError(409, '该座位时段已被预约', 'SEAT_TAKEN');
  }

  const result = await run(
    env,
    `INSERT INTO reservation(student_id, seat_id, reserve_date, start_time, end_time)
     VALUES (?,?,?,?,?)`,
    patron,
    seatId,
    date,
    start,
    end,
  );
  const id = lastId(result);
  const reservation = await loadReservation(env, id);
  return json({ reservation }, 201);
}

export async function checkin(request, env, id) {
  const auth = await requireAuth(request, env);
  const url = new URL(request.url);
  const patron = await resolvePatron(env, auth, url.searchParams.get('studentId'));
  const row = await first(
    env,
    'SELECT * FROM reservation WHERE reservation_id = ? AND student_id = ?',
    id,
    patron,
  );
  if (!row || row.reservation_status !== 'PENDING') {
    throw new ApiError(409, '当前预约不可签到', 'STATE_CONFLICT');
  }
  const now = Date.now();
  const start = parseDateTime(row.reserve_date, row.start_time);
  const end = parseDateTime(row.reserve_date, row.end_time);
  if (now < start - 15 * 60 * 1000 || now > end) {
    throw new ApiError(409, '当前预约不可签到（未到签到时间或已结束）', 'STATE_CONFLICT');
  }

  await run(
    env,
    `UPDATE reservation
        SET reservation_status = 'IN_USE', check_in_time = ?
      WHERE reservation_id = ?`,
    new Date().toISOString(),
    id,
  );
  return json({ reservation: await loadReservation(env, id) });
}

export async function cancel(request, env, id) {
  const auth = await requireAuth(request, env);
  const url = new URL(request.url);
  const patron = await resolvePatron(env, auth, url.searchParams.get('studentId'));
  const row = await first(
    env,
    'SELECT * FROM reservation WHERE reservation_id = ? AND student_id = ?',
    id,
    patron,
  );
  if (!row) {
    throw new ApiError(409, '不可取消（状态不符）', 'STATE_CONFLICT');
  }
  const start = parseDateTime(row.reserve_date, row.start_time);
  const canCancelPending =
    row.reservation_status === 'PENDING' && Date.now() < start + 15 * 60 * 1000;
  const canFinishInUse = row.reservation_status === 'IN_USE';
  if (!canCancelPending && !canFinishInUse) {
    throw new ApiError(409, '不可取消（已开始或状态不符）', 'STATE_CONFLICT');
  }

  const nextStatus = row.reservation_status === 'IN_USE' ? 'COMPLETED' : 'CANCELED';
  await run(
    env,
    'UPDATE reservation SET reservation_status = ? WHERE reservation_id = ? AND reservation_status = ?',
    nextStatus,
    id,
    row.reservation_status,
  );
  return json({ reservation: await loadReservation(env, id) });
}

export async function mine(request, env) {
  const auth = await requireAuth(request, env);
  const url = new URL(request.url);
  const patron = await resolvePatron(env, auth, url.searchParams.get('studentId'));

  // Workers Free 没有 Cron；打开“我的预约”时顺手处理该学生的超时预约
  await runViolationJob(env, patron);

  const reservations = await all(
    env,
    `SELECT r.*, s.floor, s.area, s.seat_number
       FROM reservation r
       JOIN seat s ON s.seat_id = r.seat_id
      WHERE r.student_id = ?
      ORDER BY r.reserve_date DESC, r.start_time DESC`,
    patron,
  );
  const violations = await all(
    env,
    'SELECT * FROM violation WHERE student_id = ? ORDER BY violation_time DESC',
    patron,
  );
  const creditRow = await first(
    env,
    'SELECT credit_score FROM student WHERE student_id = ?',
    patron,
  );
  return json({
    reservations,
    violations,
    credit: creditRow ? Number(creditRow.credit_score) : null,
  });
}
