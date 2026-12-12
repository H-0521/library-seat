package com.example.seat.seat;

import com.example.seat.common.ApiException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

@Component
public class PrincipalResolver {

  private final JdbcTemplate jdbc;

  public PrincipalResolver(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  public String resolvePatron(Authentication auth, String requestedStudentId) {
    boolean admin = auth.getAuthorities().stream()
        .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
    if (!admin) {
      if (requestedStudentId != null && !requestedStudentId.isBlank()) {
        throw new ApiException(403, "学生只能为自己订座", "FORBIDDEN");
      }
      return auth.getName();
    }
    if (requestedStudentId == null || requestedStudentId.isBlank()) {
      throw new ApiException(400, "管理员替订时须指定 studentId", "MISSING_STUDENT");
    }
    Integer n = jdbc.queryForObject(
        "SELECT count(*) FROM student WHERE student_id = ?", Integer.class, requestedStudentId);
    if (n == null || n == 0) {
      throw new ApiException(404, "学生不存在", "STUDENT_NOT_FOUND");
    }
    return requestedStudentId;
  }
}
