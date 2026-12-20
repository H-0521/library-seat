import { all, run } from './db.js';
import { parseDateTime } from './util.js';

const GRACE_MS = 15 * 60 * 1000;
const PENALTY = 5;

export async function runViolationJob(env, studentId = null) {
  const rows = studentId
    ? await all(
        env,
        "SELECT reservation_id, student_id, reserve_date, start_time FROM reservation WHERE reservation_status = 'PENDING' AND student_id = ?",
        studentId,
      )
    : await all(
        env,
        "SELECT reservation_id, student_id, reserve_date, start_time FROM reservation WHERE reservation_status = 'PENDING'",
      );
  const now = Date.now();
  let count = 0;

  for (const row of rows) {
    let start;
    try {
      start = parseDateTime(row.reserve_date, row.start_time);
    } catch {
      continue;
    }
    if (now <= start + GRACE_MS) continue;

    await run(
      env,
      "UPDATE reservation SET reservation_status = 'VIOLATED' WHERE reservation_id = ? AND reservation_status = 'PENDING'",
      row.reservation_id,
    );
    await run(
      env,
      `INSERT OR IGNORE INTO violation(student_id, reservation_id, violation_reason)
       VALUES (?, ?, '超时未签到')`,
      row.student_id,
      row.reservation_id,
    );
    await run(
      env,
      'UPDATE student SET credit_score = MAX(0, credit_score - ?) WHERE student_id = ?',
      PENALTY,
      row.student_id,
    );
    count++;
  }
  return count;
}
