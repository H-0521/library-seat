package com.example.seat.seat;

import com.example.seat.common.ApiException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

@Service
public class SeatService {

  private final JdbcTemplate jdbc;
  private final TransactionTemplate tx;

  public SeatService(JdbcTemplate jdbc, PlatformTransactionManager tm) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
    this.tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
  }

  public List<Map<String, Object>> available(LocalDate date, LocalTime start, LocalTime end) {
    validateRange(date, start, end);
    return jdbc.queryForList("""
        SELECT s.seat_id, s.floor, s.area, s.seat_number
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
        ORDER BY s.floor, s.area, s.seat_number
        """, date, end, start);
  }

  public Map<String, Object> reserve(String studentId, long seatId,
                                     LocalDate date, LocalTime start, LocalTime end) {
    validateRange(date, start, end);

    return tx.execute(status -> {
      List<Map<String, Object>> seat = jdbc.queryForList(
          "SELECT seat_status FROM seat WHERE seat_id = ? FOR UPDATE", seatId);
      if (seat.isEmpty() || !"ACTIVE".equals(seat.get(0).get("seat_status"))) {
        throw new ApiException(409, "座位不可用", "SEAT_INVALID");
      }

      Integer c2 = jdbc.queryForObject("""
          SELECT count(*) FROM reservation
          WHERE student_id = ? AND reserve_date = ?
            AND reservation_status IN ('PENDING','IN_USE')
            AND start_time < ? AND end_time > ?
          """, Integer.class, studentId, date, end, start);
      if (c2 != null && c2 > 0) {
        throw new ApiException(409, "您在该时段已有预约", "SELF_TAKEN");
      }

      Integer c1 = jdbc.queryForObject("""
          SELECT count(*) FROM reservation
          WHERE seat_id = ? AND reserve_date = ?
            AND reservation_status IN ('PENDING','IN_USE')
            AND start_time < ? AND end_time > ?
          """, Integer.class, seatId, date, end, start);
      if (c1 != null && c1 > 0) {
        throw new ApiException(409, "该座位时段已被预约", "SEAT_TAKEN");
      }

      return jdbc.queryForMap("""
          INSERT INTO reservation(student_id, seat_id, reserve_date, start_time, end_time)
          VALUES (?,?,?,?,?) RETURNING *
          """, studentId, seatId, date, start, end);
    });
  }

  public Map<String, Object> checkin(String studentId, long id) {
    List<Map<String, Object>> rows = jdbc.queryForList("""
        UPDATE reservation
        SET reservation_status = 'IN_USE', check_in_time = now()
        WHERE reservation_id = ? AND student_id = ? AND reservation_status = 'PENDING'
          AND LOCALTIMESTAMP >= (reserve_date + start_time - interval '15 minutes')
          AND LOCALTIMESTAMP <= (reserve_date + end_time)
        RETURNING *
        """, id, studentId);
    if (rows.isEmpty()) {
      throw new ApiException(409, "当前预约不可签到（未到签到时间或已结束）", "STATE_CONFLICT");
    }
    return rows.get(0);
  }

  public Map<String, Object> cancel(String studentId, long id) {
    List<Map<String, Object>> rows = jdbc.queryForList("""
        UPDATE reservation
        SET reservation_status = 'CANCELED'
        WHERE reservation_id = ? AND student_id = ? AND reservation_status = 'PENDING'
          AND LOCALTIMESTAMP < (reserve_date + start_time)
        RETURNING *
        """, id, studentId);
    if (rows.isEmpty()) {
      throw new ApiException(409, "不可取消（已开始或状态不符）", "STATE_CONFLICT");
    }
    return rows.get(0);
  }

  public List<Map<String, Object>> mine(String studentId) {
    return jdbc.queryForList("""
        SELECT r.*, s.floor, s.area, s.seat_number
        FROM reservation r JOIN seat s ON s.seat_id = r.seat_id
        WHERE r.student_id = ?
        ORDER BY r.reserve_date DESC, r.start_time DESC
        """, studentId);
  }

  public List<Map<String, Object>> violationsOf(String studentId) {
    return jdbc.queryForList("""
        SELECT * FROM violation WHERE student_id = ? ORDER BY violation_time DESC
        """, studentId);
  }

  public Integer creditOf(String studentId) {
    List<Integer> rows = jdbc.queryForList(
        "SELECT credit_score FROM student WHERE student_id = ?", Integer.class, studentId);
    return rows.isEmpty() ? null : rows.get(0);
  }

  private void validateRange(LocalDate date, LocalTime start, LocalTime end) {
    if (date == null || start == null || end == null) {
      throw new ApiException(400, "日期、开始时间和结束时间不能为空", "INVALID_TIME");
    }
    if (!end.isAfter(start)) {
      throw new ApiException(400, "结束时间必须晚于开始时间", "INVALID_TIME");
    }
  }
}
