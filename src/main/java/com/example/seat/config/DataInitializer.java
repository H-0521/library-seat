package com.example.seat.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class DataInitializer {

  /**
   * 初始化/覆盖种子密码：
   * - app.seed.admin-password 非空时，每次启动都把 admin_id=1 的密码重置为该值，
   *   便于公网部署时通过环境变量 APP_SEED_ADMIN_PASSWORD 设置强密码。
   * - 否则只把迁移脚本里的 PLACEHOLDER 替换为本地默认密码。
   */
  @Bean
  public CommandLineRunner initPasswords(
      JdbcTemplate jdbc,
      PasswordEncoder encoder,
      @Value("${app.seed.admin-password:}") String adminPassword,
      @Value("${app.seed.student-password:}") String studentPassword) {
    return args -> {
      if (!adminPassword.isBlank()) {
        jdbc.update("UPDATE admin SET password = ? WHERE admin_id = 1",
            encoder.encode(adminPassword));
      } else {
        Integer admins = jdbc.queryForObject(
            "SELECT count(*) FROM admin WHERE password = 'PLACEHOLDER'", Integer.class);
        if (admins != null && admins > 0) {
          jdbc.update("UPDATE admin SET password = ? WHERE password = 'PLACEHOLDER'",
              encoder.encode("admin123"));
        }
      }

      String studentSeed = studentPassword.isBlank() ? "123456" : studentPassword;
      Integer students = jdbc.queryForObject(
          "SELECT count(*) FROM student WHERE password = 'PLACEHOLDER'", Integer.class);
      if (students != null && students > 0) {
        jdbc.update("UPDATE student SET password = ? WHERE password = 'PLACEHOLDER'",
            encoder.encode(studentSeed));
      }
    };
  }
}
