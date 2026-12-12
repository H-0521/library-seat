package com.example.seat.common;

import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.HashMap;
import java.util.Map;

@RestControllerAdvice
public class GlobalExceptionHandler {

  @ExceptionHandler(ApiException.class)
  public ResponseEntity<?> handleApi(ApiException e) {
    Map<String, Object> body = new HashMap<>();
    body.put("error", e.getMessage());
    if (e.code != null) body.put("code", e.code);
    return ResponseEntity.status(e.status).body(body);
  }

  @ExceptionHandler(BadCredentialsException.class)
  public ResponseEntity<?> handleBadCred(BadCredentialsException e) {
    return ResponseEntity.status(401).body(Map.of("error", "账号或密码错误"));
  }

  @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
  public ResponseEntity<?> handleDataIntegrity(Exception e) {
    return ResponseEntity.status(409).body(Map.of("error", "数据冲突，请重试"));
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<?> handleOther(Exception e) {
    // 公网部署时不把 SQL/堆栈细节返回给浏览器，只写服务端日志
    e.printStackTrace();
    return ResponseEntity.status(500).body(Map.of("error", "服务器内部错误"));
  }
}
