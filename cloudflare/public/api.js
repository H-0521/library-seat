let csrfToken = null;

// Netlify 的 /api/* rewrite 不可靠，netlify.app 下直接调用 Function
const USE_NETLIFY_PROXY = location.hostname.endsWith('.netlify.app');

function apiUrl(url) {
  if (!USE_NETLIFY_PROXY || !url.startsWith('/api/')) return url;
  const raw = url.slice(5);
  const q = raw.indexOf('?');
  const path = q >= 0 ? raw.slice(0, q) : raw;
  const query = q >= 0 ? raw.slice(q + 1) : '';
  return '/.netlify/functions/proxy?__path=' + encodeURIComponent(path) +
    (query ? '&' + query : '');
}

async function ensureCsrf() {
  if (csrfToken) return csrfToken;
  const r = await fetch(apiUrl('/api/auth/csrf'), { credentials: 'include' });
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
  const r = await fetch(apiUrl(url), { credentials: 'include', ...opt, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) csrfToken = null;
    const error = new Error(data.error || ('请求失败 ' + r.status));
    error.status = r.status;
    throw error;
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
