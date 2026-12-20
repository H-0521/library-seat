import nodemailer from 'nodemailer';
import { timingSafeEqual } from 'node:crypto';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  };
}

function header(event, name) {
  const headers = event.headers || {};
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) return headers[key];
  }
  return '';
}

function authorized(event) {
  const expected = process.env.EMAIL_SHARED_SECRET || '';
  const provided = String(header(event, 'x-email-secret') || '');
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method Not Allowed' });
  if (!authorized(event)) return json(401, { error: 'Unauthorized' });

  const user = process.env.QQ_SMTP_USER || '';
  const pass = process.env.QQ_SMTP_PASS || '';
  const host = process.env.QQ_SMTP_HOST || 'smtp.qq.com';
  const port = Number(process.env.QQ_SMTP_PORT || 465);
  const secure = String(process.env.QQ_SMTP_SECURE || 'true') !== 'false';
  if (!user || !pass) {
    return json(503, { error: 'QQ SMTP is not configured' });
  }

  let body;
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body || '', 'base64').toString('utf8')
      : event.body || '{}';
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'Invalid JSON' });
  }

  const to = String(body.to || '').trim();
  const subject = String(body.subject || '图书馆座位预约系统')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 200);
  const text = String(body.text || '');
  if (!EMAIL_RE.test(to) || to.length > 254) {
    return json(400, { error: 'Invalid recipient' });
  }
  if (!text || text.length > 10000) {
    return json(400, { error: 'Invalid mail body' });
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  try {
    await transporter.sendMail({
      from: {
        name: process.env.QQ_SMTP_FROM_NAME || '图书馆座位预约',
        address: user,
      },
      to,
      subject,
      text,
    });
    return json(200, { ok: true });
  } catch (error) {
    console.error('QQ SMTP send failed:', error?.message || error);
    return json(502, { error: 'Email delivery failed' });
  } finally {
    transporter.close();
  }
}
