package com.example.seat.seat;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/seats")
public class SeatController {

  private final SeatService svc;
  private final PrincipalResolver resolver;

  public SeatController(SeatService svc, PrincipalResolver resolver) {
    this.svc = svc;
    this.resolver = resolver;
  }

  @GetMapping("/available")
  public Map<String, Object> available(@RequestParam String date,
                                       @RequestParam String start,
                                       @RequestParam String end) {
    return Map.of("seats", svc.available(
        LocalDate.parse(date), LocalTime.parse(start), LocalTime.parse(end)));
  }

  @PostMapping
  public ResponseEntity<?> reserve(@RequestBody ReserveReq req, Authentication auth) {
    String patron = resolver.resolvePatron(auth, req.studentId());
    var r = svc.reserve(patron, req.seatId(), req.date(), req.start(), req.end());
    return ResponseEntity.status(201).body(Map.of("reservation", r));
  }

  @PostMapping("/{id}/checkin")
  public Map<String, Object> checkin(@PathVariable long id,
                                     @RequestParam(required = false) String studentId,
                                     Authentication auth) {
    String patron = resolver.resolvePatron(auth, studentId);
    return Map.of("reservation", svc.checkin(patron, id));
  }

  @PostMapping("/{id}/cancel")
  public Map<String, Object> cancel(@PathVariable long id,
                                    @RequestParam(required = false) String studentId,
                                    Authentication auth) {
    String patron = resolver.resolvePatron(auth, studentId);
    return Map.of("reservation", svc.cancel(patron, id));
  }

  @GetMapping("/mine")
  public Map<String, Object> mine(@RequestParam(required = false) String studentId,
                                  Authentication auth) {
    String patron = resolver.resolvePatron(auth, studentId);
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("reservations", svc.mine(patron));
    body.put("violations", svc.violationsOf(patron));
    body.put("credit", svc.creditOf(patron));
    return body;
  }

  public record ReserveReq(String studentId, long seatId,
                           LocalDate date, LocalTime start, LocalTime end) {}
}
