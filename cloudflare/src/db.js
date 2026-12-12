export async function first(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).first();
}

export async function all(env, sql, ...args) {
  const result = await env.DB.prepare(sql).bind(...args).all();
  return result.results || [];
}

export async function run(env, sql, ...args) {
  return env.DB.prepare(sql).bind(...args).run();
}

export function lastId(result) {
  return result?.meta?.last_row_id ?? null;
}
