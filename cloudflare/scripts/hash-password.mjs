// 生成与 Worker 兼容的 PBKDF2 密码哈希
// 用法：node scripts/hash-password.mjs '新密码'
import crypto from 'node:crypto';

const password = process.argv[2];
if (!password) {
  console.error("用法: node scripts/hash-password.mjs '新密码'");
  process.exit(1);
}

const iterations = 10000;
const salt = crypto.randomBytes(16);
const hash = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256');
console.log(`pbkdf2$${iterations}$${salt.toString('base64')}$${hash.toString('base64')}`);
