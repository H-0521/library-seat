-- 初始账号：管理员 1（密码为部署时设置的强密码）
-- 学生 2023001、2023002 / 123456
INSERT OR IGNORE INTO admin(admin_id, admin_name, password_hash) VALUES
  (1, '管理员', 'pbkdf2$10000$k7jvbOEqvHrPYVeuxfU4xg==$VPO65ZngkegLDp9PWCu5tN5ymbCbm+yRfDlHc/YTofw=');

INSERT OR IGNORE INTO student(student_id, student_name, password_hash, phone) VALUES
  ('2023001', '张三', 'pbkdf2$10000$tWLMS+NTW93t7p17eQu5aA==$YVIqZt6D74ATTi4pD1YC0rxc3I+PwAjowmEoIPBHJTU=', '13800000001'),
  ('2023002', '李四', 'pbkdf2$10000$tv7XlrSYDXAch0CwHEJgiQ==$ZIh0nf73xnF143kElBK+otjiFGjKmaJFcSG/1QDvG8E=', '13800000002');

INSERT OR IGNORE INTO seat(floor, area, seat_number) VALUES
  ('3F','A区','A-01'),('3F','A区','A-02'),('3F','A区','A-03'),
  ('3F','B区','B-01'),('3F','B区','B-02'),
  ('4F','A区','A-01'),('4F','A区','A-02');
