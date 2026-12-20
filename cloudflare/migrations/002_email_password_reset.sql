-- 给已有 D1 数据库增加邮箱字段和密码重置 token 表。
-- 只对现有数据库执行一次；新数据库直接使用 schema.sql。

ALTER TABLE student ADD COLUMN email TEXT;
ALTER TABLE admin ADD COLUMN email TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_email
  ON student(email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_email
  ON admin(email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS password_reset (
  token_hash TEXT PRIMARY KEY,
  user_type  TEXT NOT NULL CHECK (user_type IN ('student','admin')),
  user_id    TEXT NOT NULL,
  email      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reset_email ON password_reset(email, created_at);
CREATE INDEX IF NOT EXISTS idx_reset_expires ON password_reset(expires_at);
