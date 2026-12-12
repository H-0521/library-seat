package com.example.seat.credit;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Map;

@Component
public class ViolationJob {

  private static final int GRACE_MIN = 15;
  private static final int PENALTY = 5;

  private final JdbcTemplate jdbc;
  private final TransactionTemplate tx;

  public ViolationJob(JdbcTemplate jdbc, PlatformTransactionManager tm) {
    this.jdbc = jdbc;
    this.tx = new TransactionTemplate(tm);
  }

  @Scheduled(fixedDelay = 60_000, initialDelay = 10_000)
  public void scan() {
    tx.executeWithoutResult(status -> {
      List<Map<String, Object>> rows = jdbc.queryForList("""
          SELECT reservation_id, student_id FROM reservation
          WHERE reservation_status = 'PENDING'
            AND reserve_date + start_time + make_interval(mins => ?) < LOCALTIMESTAMP
          FOR UPDATE SKIP LOCKED
          """, GRACE_MIN);
      for (Map<String, Object> r : rows) {
        long id = ((Number) r.get("reservation_id")).longValue();
        String sid = (String) r.get("student_id");
        jdbc.update(
            "UPDATE reservation SET reservation_status = 'VIOLATED' WHERE reservation_id = ?", id);
        jdbc.update("""
            INSERT INTO violation(student_id, reservation_id, violation_reason)
            VALUES (?,?, '超时未签到') ON CONFLICT (reservation_id) DO NOTHING
            """, sid, id);
        jdbc.update(
            "UPDATE student SET credit_score = GREATEST(0, credit_score - ?) WHERE student_id = ?",
            PENALTY, sid);
      }
    });
  }
}
