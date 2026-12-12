CREATE TABLE student (
  student_id   VARCHAR(20) PRIMARY KEY,
  student_name VARCHAR(20) NOT NULL,
  password     VARCHAR(100) NOT NULL,
  phone        VARCHAR(20),
  credit_score INT NOT NULL DEFAULT 100 CHECK (credit_score BETWEEN 0 AND 100)
);

CREATE TABLE admin (
  admin_id   BIGSERIAL PRIMARY KEY,
  admin_name VARCHAR(20) NOT NULL,
  password   VARCHAR(100) NOT NULL,
  phone      VARCHAR(20)
);

CREATE TABLE seat (
  seat_id     BIGSERIAL PRIMARY KEY,
  floor       VARCHAR(20) NOT NULL,
  area        VARCHAR(30) NOT NULL,
  seat_number VARCHAR(20) NOT NULL,
  seat_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
              CHECK (seat_status IN ('ACTIVE','DISABLED')),
  UNIQUE (floor, area, seat_number)
);

CREATE TABLE reservation (
  reservation_id     BIGSERIAL PRIMARY KEY,
  student_id         VARCHAR(20) NOT NULL REFERENCES student(student_id),
  seat_id            BIGINT NOT NULL REFERENCES seat(seat_id),
  reserve_date       DATE NOT NULL,
  start_time         TIME NOT NULL,
  end_time           TIME NOT NULL,
  reservation_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                     CHECK (reservation_status IN ('PENDING','IN_USE','COMPLETED','CANCELED','VIOLATED')),
  check_in_time      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
CREATE INDEX idx_res_seat_time ON reservation(seat_id, reserve_date, start_time, end_time);
CREATE INDEX idx_res_student  ON reservation(student_id, reserve_date DESC);

CREATE TABLE violation (
  violation_id     BIGSERIAL PRIMARY KEY,
  student_id       VARCHAR(20) NOT NULL REFERENCES student(student_id),
  reservation_id   BIGINT NOT NULL UNIQUE REFERENCES reservation(reservation_id),
  violation_reason VARCHAR(100) NOT NULL,
  violation_time   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 初始数据：密码先用占位串，启动后由 DataInitializer 覆盖为 BCrypt
INSERT INTO admin(admin_name, password) VALUES ('管理员', 'PLACEHOLDER');
INSERT INTO student(student_id, student_name, password, phone) VALUES
  ('2023001', '张三', 'PLACEHOLDER', '13800000001'),
  ('2023002', '李四', 'PLACEHOLDER', '13800000002');
INSERT INTO seat(floor, area, seat_number) VALUES
  ('3F','A区','A-01'),('3F','A区','A-02'),('3F','A区','A-03'),
  ('3F','B区','B-01'),('3F','B区','B-02'),
  ('4F','A区','A-01'),('4F','A区','A-02');
