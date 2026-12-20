import {
  changePassword,
  csrf,
  csrfCheck,
  forgotPassword,
  login,
  logout,
  me,
  register,
  resetPassword,
  updateEmail,
} from './auth.js';
import { available, cancel, checkin, mine, reserve } from './seats.js';
import {
  addSeat,
  listReservations,
  listSeats,
  listViolations,
  overview,
  resetStudentPassword,
  runViolations,
  setSeatStatus,
} from './admin.js';
import { runViolationJob } from './cron.js';
import { ApiError, json } from './util.js';

function methodNotAllowed() {
  return json({ error: '请求方法不支持' }, 405);
}

async function routeApi(request, env, url) {
  const method = request.method.toUpperCase();
  const path = url.pathname;

  if (path === '/api/auth/csrf' && method === 'GET') return csrf(request);
  if (path === '/api/auth/login' && method === 'POST') return login(request, env);
  if (path === '/api/auth/register' && method === 'POST') return register(request, env);
  if (path === '/api/auth/me' && method === 'GET') return me(request, env);
  if (path === '/api/auth/change-password' && method === 'POST') return changePassword(request, env);
  if (path === '/api/auth/email' && method === 'POST') return updateEmail(request, env);
  if (path === '/api/auth/forgot-password' && method === 'POST') return forgotPassword(request, env);
  if (path === '/api/auth/reset-password' && method === 'POST') return resetPassword(request, env);
  if (path === '/api/auth/logout' && method === 'POST') return logout(request, env);

  if (path === '/api/seats/available' && method === 'GET') return available(request, env);
  if (path === '/api/seats/mine' && method === 'GET') return mine(request, env);
  if (path === '/api/seats' && method === 'POST') return reserve(request, env);

  const seatAction = path.match(/^\/api\/seats\/(\d+)\/(checkin|cancel)$/);
  if (seatAction && method === 'POST') {
    const id = Number(seatAction[1]);
    if (seatAction[2] === 'checkin') return checkin(request, env, id);
    return cancel(request, env, id);
  }

  if (path === '/api/admin/overview' && method === 'GET') return overview(request, env);
  if (path === '/api/admin/seats' && method === 'GET') return listSeats(request, env);
  if (path === '/api/admin/seats' && method === 'POST') return addSeat(request, env);
  if (path === '/api/admin/reservations' && method === 'GET') return listReservations(request, env);
  if (path === '/api/admin/violations' && method === 'GET') return listViolations(request, env);
  if (path === '/api/admin/run-violations' && method === 'POST') return runViolations(request, env);
  if (path === '/api/admin/reset-password' && method === 'POST') return resetStudentPassword(request, env);

  const seatStatus = path.match(/^\/api\/admin\/seats\/(\d+)\/status$/);
  if (seatStatus && method === 'PATCH') return setSeatStatus(request, env, Number(seatStatus[1]));

  if (path.startsWith('/api/')) {
    return json({ error: '接口不存在' }, 404);
  }
  return methodNotAllowed();
}

function handleError(error) {
  if (error instanceof ApiError) {
    const body = { error: error.message };
    if (error.code) body.code = error.code;
    return json(body, error.status);
  }
  const message = String(error?.message || '');
  if (message.includes('UNIQUE constraint failed')) {
    return json({ error: '数据冲突，请重试' }, 409);
  }
  console.error(error);
  return json({ error: '服务器内部错误' }, 500);
}

export async function handleApi(request, env) {
  try {
    csrfCheck(request);
    return await routeApi(request, env, new URL(request.url));
  } catch (error) {
    return handleError(error);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runViolationJob(env).catch((error) => {
        console.error('violation job failed', error);
      }),
    );
  },
};
