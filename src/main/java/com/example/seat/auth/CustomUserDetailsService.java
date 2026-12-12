package com.example.seat.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

@Service
public class CustomUserDetailsService implements UserDetailsService {

  private final JdbcTemplate jdbc;

  public CustomUserDetailsService(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
    if (username.startsWith("adm:")) {
      String id = username.substring(4);
      long adminId;
      try {
        adminId = Long.parseLong(id);
      } catch (NumberFormatException e) {
        throw new UsernameNotFoundException(username);
      }
      List<Map<String, Object>> rows = jdbc.queryForList(
          "SELECT * FROM admin WHERE admin_id = ?", adminId);
      if (rows.isEmpty()) throw new UsernameNotFoundException(username);
      Map<String, Object> r = rows.get(0);
      return User.withUsername(username)
          .password((String) r.get("password"))
          .roles("ADMIN")
          .build();
    }
    List<Map<String, Object>> rows = jdbc.queryForList(
        "SELECT * FROM student WHERE student_id = ?", username);
    if (rows.isEmpty()) throw new UsernameNotFoundException(username);
    Map<String, Object> r = rows.get(0);
    return User.withUsername(username)
        .password((String) r.get("password"))
        .roles("STUDENT")
        .build();
  }
}
