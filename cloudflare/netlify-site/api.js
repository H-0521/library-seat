let csrfToken = null;

async function ensureCsrf() {
  if (csrfToken) return csrfToken;
  const r = await fetch('/api/auth/csrf', { credentials: 'include' });
  const d = await r.json();
  csrfToken = d.token;
  return csrfToken;
}

async function api(url, opt = {}) {
  const method = (opt.method || 'GET').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(opt.headers || {}) };
  if (method !== 'GET' && method !== 'HEAD') {
    headers['X-XSRF-TOKEN'] = await ensureCsrf();
  }
  const r = await fetch(url, { credentials: 'include', ...opt, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) csrfToken = null;
    throw new Error(data.error || ('请求失败 ' + r.status));
  }
  return data;
}

async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } finally {
    csrfToken = null;
    location.href = '/index.html';
  }
}
