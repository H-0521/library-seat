const WORKER_ORIGIN =
  process.env.WORKER_ORIGIN ||
  'https://library-seat.libraryseat-h0521.workers.dev';

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'content-encoding',
]);

export async function handler(event) {
  const incoming = new URL(event.rawUrl);
  const splat = incoming.searchParams.get('__path') || '';
  incoming.searchParams.delete('__path');

  const target = new URL(WORKER_ORIGIN);
  target.pathname = `/api/${splat}`.replace(/\/+$/, '') || '/api';
  target.search = incoming.search;

  const headers = {};
  for (const [key, value] of Object.entries(event.headers || {})) {
    if (!HOP_BY_HOP.has(key.toLowerCase())) headers[key] = value;
  }

  let body;
  if (event.body) {
    body = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64')
      : event.body;
  }

  let response;
  try {
    response = await fetch(target.toString(), {
      method: event.httpMethod,
      headers,
      body,
      redirect: 'manual',
    });
  } catch (error) {
    return {
      statusCode: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: `上游连接失败: ${error.message}` }),
    };
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const responseHeaders = {};
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    if (HOP_BY_HOP.has(key.toLowerCase())) return;
    responseHeaders[key] = value;
  });

  const result = {
    statusCode: response.status,
    headers: responseHeaders,
    body: buffer.toString('base64'),
    isBase64Encoded: true,
  };

  const cookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : response.headers.get('set-cookie')
        ? [response.headers.get('set-cookie')]
        : [];
  if (cookies.length) result.multiValueHeaders = { 'Set-Cookie': cookies };

  return result;
}
