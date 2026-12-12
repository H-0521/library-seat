package com.example.seat.admin;

import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/admin")
public class AdminController {

  private final JdbcTemplate jdbc;

  public AdminController(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @GetMapping("/seats")
  public Map<String, Object> listSeats() {
    return Map.of("seats", jdbc.queryForList(
        "SELECT * FROM seat ORDER BY floor, area, seat_number"));
  }

  @PostMapping("/seats")
  public ResponseEntity<?> addSeat(@RequestBody SeatReq req) {
    var row = jdbc.queryForMap("""
        INSERT INTO seat(floor, area, seat_number) VALUES (?,?,?) RETURNING *
        """, req.floor(), req.area(), req.seatNumber());
    return ResponseEntity.status(201).body(Map.of("seat", row));
  }

  @PatchMapping("/seats/{id}/status")
  public Map<String, Object> setStatus(@PathVariable long id,
                                       @RequestBody Map<String, String> body) {
    var row = jdbc.queryForMap(
        "UPDATE seat SET seat_status = ? WHERE seat_id = ? RETURNING *",
        body.get("status"), id);
    return Map.of("seat", row);
  }

  @GetMapping("/reservations")
  public Map<String, Object> allReservations() {
    return Map.of("reservations", jdbc.queryForList("""
        SELECT r.*, st.student_name, s.floor, s.area, s.seat_number
        FROM reservation r
        JOIN student st ON st.student_id = r.student_id
        JOIN seat s ON s.seat_id = r.seat_id
        ORDER BY r.reserve_date DESC, r.start_time DESC
        """));
  }

  @GetMapping("/violations")
  public Map<String, Object> violations() {
    return Map.of("violations", jdbc.queryForList("""
        SELECT v.*, st.student_name
        FROM violation v JOIN student st ON st.student_id = v.student_id
        ORDER BY v.violation_time DESC
        """));
  }

  public record SeatReq(String floor, String area, String seatNumber) {}
}
