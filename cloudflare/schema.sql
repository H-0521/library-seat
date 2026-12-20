CREATE TABLE IF NOT EXISTS student (
  student_id   TEXT PRIMARY KEY,
  student_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  phone        TEXT,
  email        TEXT,
  credit_score INTEGER NOT NULL DEFAULT 100 CHECK (credit_score BETWEEN 0 AND 100)
);

CREATE TABLE IF NOT EXISTS admin (
  admin_id     INTEGER PRIMARY KEY,
  admin_name   TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  phone        TEXT,
  email        TEXT
);

CREATE TABLE IF NOT EXISTS seat (
  seat_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  floor       TEXT NOT NULL,
  area        TEXT NOT NULL,
  seat_number TEXT NOT NULL,
  seat_status TEXT NOT NULL DEFAULT 'ACTIVE'
              CHECK (seat_status IN ('ACTIVE','DISABLED')),
  UNIQUE (floor, area, seat_number)
);

CREATE TABLE IF NOT EXISTS reservation (
  reservation_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id         TEXT NOT NULL REFERENCES student(student_id),
  seat_id            INTEGER NOT NULL REFERENCES seat(seat_id),
  reserve_date       TEXT NOT NULL,
  start_time         TEXT NOT NULL,
  end_time           TEXT NOT NULL,
  reservation_status TEXT NOT NULL DEFAULT 'PENDING'
                     CHECK (reservation_status IN ('PENDING','IN_USE','COMPLETED','CANCELED','VIOLATED')),
  check_in_time      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_res_seat_time
  ON reservation(seat_id, reserve_date, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_res_student
  ON reservation(student_id, reserve_date DESC);

CREATE TABLE IF NOT EXISTS violation (
  violation_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id       TEXT NOT NULL REFERENCES student(student_id),
  reservation_id   INTEGER NOT NULL UNIQUE REFERENCES reservation(reservation_id),
  violation_reason TEXT NOT NULL,
  violation_time   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS session (
  token_hash TEXT PRIMARY KEY,
  user_type  TEXT NOT NULL CHECK (user_type IN ('student','admin')),
  user_id    TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_expires ON session(expires_at);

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
