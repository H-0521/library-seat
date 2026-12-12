package com.example.seat.auth;

import com.example.seat.common.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

  private final AuthenticationManager authManager;
  private final JdbcTemplate jdbc;
  private final PasswordEncoder passwordEncoder;
  private final boolean registrationEnabled;
  private final SecurityContextRepository securityContextRepository =
      new HttpSessionSecurityContextRepository();

  public AuthController(AuthenticationManager authManager,
                        JdbcTemplate jdbc,
                        PasswordEncoder passwordEncoder,
                        @Value("${app.registration.enabled:true}") boolean registrationEnabled) {
    this.authManager = authManager;
    this.jdbc = jdbc;
    this.passwordEncoder = passwordEncoder;
    this.registrationEnabled = registrationEnabled;
  }

  /**
   * 返回原始 CSRF token。CsrfFilter 已经通过延迟 Supplier 把 token 放进 request attribute，
   * 这里读取即可；首次读取时 CookieCsrfTokenRepository 会写入 XSRF-TOKEN Cookie。
   */
  @GetMapping("/csrf")
  public Map<String, String> csrf(HttpServletRequest request) {
    CsrfToken token = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
    if (token == null) token = (CsrfToken) request.getAttribute("_csrf");
    if (token == null) throw new ApiException(500, "CSRF token 未初始化");
    return Map.of("token", token.getToken());
  }

  @PostMapping("/login")
  public Map<String, Object> login(@RequestBody LoginReq req,
                                   HttpServletRequest request,
                                   HttpServletResponse response) {
    if (req.role() == null || req.id() == null || req.password() == null) {
      throw new ApiException(400, "请填写角色、账号和密码", "INVALID_LOGIN");
    }
    String username = "admin".equals(req.role()) ? "adm:" + req.id() : req.id();
    Authentication auth = authManager.authenticate(
        new UsernamePasswordAuthenticationToken(username, req.password()));
    establishSession(auth, request, response);

    boolean admin = isAdmin(auth);
    return Map.of("id", req.id(), "role", req.role(), "admin", admin);
  }

  /**
   * 学生自助注册。注册成功后直接建立登录会话，前端无需再登录一次。
   * 该接口仍受 CSRF 保护：前端必须先 GET /api/auth/csrf 再带 X-XSRF-TOKEN 提交。
   */
  @PostMapping("/register")
  public Map<String, Object> register(@RequestBody RegisterReq req,
                                      HttpServletRequest request,
                                      HttpServletResponse response) {
    if (!registrationEnabled) {
      throw new ApiException(403, "当前未开放注册", "REGISTRATION_DISABLED");
    }

    String studentId = req.studentId() == null ? "" : req.studentId().trim();
    String name = req.name() == null ? "" : req.name().trim();
    String password = req.password() == null ? "" : req.password();
    String phone = req.phone() == null ? "" : req.phone().trim();

    if (!studentId.matches("[A-Za-z0-9_-]{4,20}")) {
      throw new ApiException(400, "学号需为 4-20 位字母、数字、下划线或短横线", "INVALID_STUDENT_ID");
    }
    if (name.isEmpty() || name.length() > 20) {
      throw new ApiException(400, "姓名不能为空且不超过 20 个字符", "INVALID_NAME");
    }
    // 姓名会展示在管理员页面，限制为文字/数字/常用姓名符号，避免 HTML 注入
    if (!name.matches("[\\p{L}\\p{N}·.'\\- ]{1,20}")) {
      throw new ApiException(400, "姓名只能包含中文、字母、数字、空格、点、短横线或·", "INVALID_NAME");
    }
    if (password.length() < 6 || password.length() > 32) {
      throw new ApiException(400, "密码长度需为 6-32 位", "INVALID_PASSWORD");
    }
    if (!phone.isEmpty() && phone.length() > 20) {
      throw new ApiException(400, "手机号不能超过 20 个字符", "INVALID_PHONE");
    }

    Integer exists = jdbc.queryForObject(
        "SELECT count(*) FROM student WHERE student_id = ?", Integer.class, studentId);
    if (exists != null && exists > 0) {
      throw new ApiException(409, "该学号已注册", "STUDENT_EXISTS");
    }

    try {
      jdbc.update("""
          INSERT INTO student(student_id, student_name, password, phone)
          VALUES (?,?,?,?)
          """, studentId, name, passwordEncoder.encode(password), phone.isEmpty() ? null : phone);
    } catch (DuplicateKeyException e) {
      // 并发注册同一学号时由主键兜底
      throw new ApiException(409, "该学号已注册", "STUDENT_EXISTS");
    }

    Authentication auth = authManager.authenticate(
        new UsernamePasswordAuthenticationToken(studentId, password));
    establishSession(auth, request, response);
    return Map.of("id", studentId, "name", name, "admin", false);
  }

  @GetMapping("/me")
  public Map<String, Object> me(Authentication auth) {
    if (auth == null) throw new ApiException(401, "未登录");
    return Map.of("username", auth.getName(), "admin", isAdmin(auth));
  }

  private void establishSession(Authentication auth,
                                HttpServletRequest request,
                                HttpServletResponse response) {
    // 登录成功后轮换 session id，防止 session fixation
    request.getSession(true);
    request.changeSessionId();

    SecurityContext context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(auth);
    SecurityContextHolder.setContext(context);
    securityContextRepository.saveContext(context, request, response);
  }

  private boolean isAdmin(Authentication auth) {
    return auth.getAuthorities().stream()
        .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
  }

  public record LoginReq(String role, String id, String password) {}

  public record RegisterReq(String studentId, String name, String phone, String password) {}
}
