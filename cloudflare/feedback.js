import { deliverFeedbackMail, feedbackMailConfigured } from './feedback-mail.js';

const allowedSites = new Set([
  'https://baitaponluyencode.buitrunghuy20082.workers.dev',
  'https://huybui0808.github.io',
]);
const kinds = new Set(['problem', 'file', 'test', 'suggestion', 'other']);
const MAX_BYTES = 32 * 1024;
const statuses = new Set(['new', 'reviewing', 'resolved', 'archived']);
const supabaseUrl = 'https://dcdvtpmihijzbieblwfa.supabase.co';
const publishableKey = 'sb_publishable_Fb40gK9h5FiDyJSI05nH0g_TmXM8W-m';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function identify(request, requireSuper, fetcher) {
  try { return await identifyAccount(request, requireSuper, fetcher); }
  catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
    throw Object.assign(Error(), { status: 503, code: 'auth_unavailable' });
  }
}

async function identifyAccount(request, requireSuper, fetcher) {
  const authorization = request.headers.get('Authorization');
  if (!authorization && !requireSuper) return null;
  if (!/^Bearer [A-Za-z0-9._~-]{20,4096}$/.test(authorization || '')) throw Object.assign(Error(), { status: 401 });
  const headers = { apikey: publishableKey, Authorization: authorization };
  // VI: Worker không hỗ trợ redirect='error' mặc định. Không theo chuyển hướng để bảo vệ token.
  // EN: Workers reject redirect='error' by default. Never follow redirects with credentials.
  const options = { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) };
  const result = await fetcher(supabaseUrl + '/auth/v1/user', options);
  if (result.status === 401 || result.status === 403) throw Object.assign(Error(), { status: 401 });
  if (!result.ok) throw Error('auth_unavailable');
  const user = await result.json();
  if (!uuid.test(user.id || '')) throw Object.assign(Error(), { status: 401 });
  if (requireSuper) {
    if (user.banned_until && Date.parse(user.banned_until) > Date.now()) throw Object.assign(Error(), { status: 403 });
    const rpc = name => fetcher(supabaseUrl + '/rest/v1/rpc/' + name, {
      ...options, method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}',
    });
    const [role, lock] = await Promise.all([rpc('get_my_role'), rpc('get_my_lock_status')]);
    if (!role.ok || !lock.ok) throw Error('role_unavailable');
    const roleValue = await role.json(), locked = await lock.json();
    if (typeof locked !== 'boolean') throw Error('role_unavailable');
    if (roleValue !== 'super_admin' || locked) throw Object.assign(Error(), { status: 403 });
  }
  return { id: user.id, anonymous: user.is_anonymous === true, email: typeof user.email === 'string' && user.email.length <= 254 && !/[\r\n]/.test(user.email) ? user.email : null };
}

function allowedOrigin(origin) {
  if (allowedSites.has(origin)) return true;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.origin === origin;
  } catch { return false; }
}

function reply(status, body, origin) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

async function readBody(request) {
  const length = request.headers.get('Content-Length');
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) throw Error('size');
  if (!request.body) throw Error('size');
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw Error('size'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

function clean(value, max, required = false) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw Error('invalid');
  const result = value.trim();
  if (required && !result) throw Error('invalid');
  return result;
}

export async function handleFeedback(request, env, fetcher = fetch, ctx = null) {
  const origin = request.headers.get('Origin');
  if (!allowedOrigin(origin)) return reply(403, { error: 'origin' });
  const fail = (status, error) => reply(status, { error }, origin);
  if (new URL(request.url).pathname !== '/api/feedback') return fail(404, 'not_found');
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600', Vary: 'Origin',
  } });
  if (request.method !== 'POST') return fail(405, 'method');
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'type');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!env.TRANSFER_DB || !env.FEEDBACK_LIMIT || !ip) return fail(503, 'unavailable');
  let storageStarted = false;
  try {
    if (!(await env.FEEDBACK_LIMIT.limit({ key: ip })).success) return fail(429, 'rate');
    let user;
    try { user = await identify(request, false, fetcher); }
    catch (error) { return fail(error.status || 503, error.status === 401 ? 'auth' : error.code || 'unavailable'); }
    if (!user || user.anonymous || !user.email) return fail(401, 'auth');
    let report;
    try {
      const data = await readBody(request);
      if (!data || typeof data !== 'object' || !/^[a-f0-9]{32}$/.test(data.id) || !kinds.has(data.kind)) throw Error('invalid');
      report = { id: data.id, kind: data.kind, subject: clean(data.subject, 120, true),
        message: clean(data.message, 3000, true), steps: clean(data.steps, 2000),
        expected: clean(data.expected, 1500), context: '' };
      if (/[\r\n]/.test(report.subject + report.context)) throw Error('invalid');
    } catch { return fail(400, 'invalid'); }
    storageStarted = true;
    const db = env.TRANSFER_DB, now = Math.floor(Date.now() / 1000);
    // Cùng một mã gửi lại sau khi mất kết nối không tạo bản sao.
    const existing = await db.prepare('SELECT kind, subject, message, steps, expected, context, user_id FROM feedback_reports WHERE id = ?').bind(report.id).first();
    if (existing) return existing.user_id === (user?.id || null) && Object.keys(existing).filter(key => key !== 'user_id' && key !== 'context').every(key => existing[key] === report[key])
      ? reply(200, { ok: true }, origin) : fail(409, 'conflict');
    const bucket = Math.floor(now / 3600);
    const budget = await db.prepare(`INSERT INTO feedback_budgets (bucket, count) VALUES (?, 1)
      ON CONFLICT(bucket) DO UPDATE SET count = count + 1 WHERE count < 120 RETURNING count`).bind(bucket).first();
    if (!budget) return fail(429, 'rate');
    await db.prepare(`INSERT INTO feedback_reports (id, kind, subject, message, steps, expected, context, created_at, user_id, user_email)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`).bind(report.id, report.kind, report.subject,
      report.message, report.steps, report.expected, report.context, now, user?.id || null, user?.email || null).run();
    const saved = await db.prepare('SELECT kind, subject, message, steps, expected, context, user_id FROM feedback_reports WHERE id = ?').bind(report.id).first();
    if (!saved || saved.user_id !== (user?.id || null) || !Object.keys(saved).filter(key => key !== 'user_id' && key !== 'context').every(key => saved[key] === report[key])) return fail(409, 'conflict');
    if (ctx) ctx.waitUntil(deliverFeedbackMail(env, report.id).catch(() => {}));
    return reply(201, { ok: true }, origin);
  } catch { return fail(503, storageStarted ? 'storage_unavailable' : 'unavailable'); }
}

export async function cleanFeedback(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.TRANSFER_DB) return;
  await env.TRANSFER_DB.batch([
    env.TRANSFER_DB.prepare('DELETE FROM feedback_budgets WHERE bucket < ?').bind(Math.floor(now / 3600) - 48),
  ]);
}

export async function handleFeedbackManagement(request, env, fetcher = fetch) {
  const origin = request.headers.get('Origin');
  if (!allowedOrigin(origin)) return reply(403, { error: 'origin' });
  const fail = (status, error) => reply(status, { error }, origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600', Vary: 'Origin',
  } });
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) return fail(405, 'method');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!env.TRANSFER_DB || !env.TRANSFER_LIMIT || !ip) return fail(503, 'unavailable');
  let storageStarted = false;
  try {
    if (!(await env.TRANSFER_LIMIT.limit({ key: ip })).success) return fail(429, 'rate');
    let user;
    try { user = await identify(request, true, fetcher); }
    catch (error) { return fail(error.status || 503, error.status === 403 ? 'forbidden' : error.status === 401 ? 'auth' : error.code || 'unavailable'); }
    storageStarted = true;
    const db = env.TRANSFER_DB;
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'type');
    if (request.method === 'POST') {
      let query;
      try { query = await readBody(request); } catch { return fail(400, 'invalid'); }
      const status = query?.status || 'all', cursor = query?.cursor || '';
      if (typeof status !== 'string' || typeof cursor !== 'string' || (status !== 'all' && !statuses.has(status)) ||
          (cursor && !/^\d{1,12}:[a-f0-9]{32}$/.test(cursor))) return fail(400, 'invalid');
      let account, reportId;
      try {
        account = clean(query?.account || '', 254);
        reportId = query?.id || null;
        if (reportId !== null && (typeof reportId !== 'string' || !/^[a-f0-9]{32}$/.test(reportId))) throw Error();
      } catch { return fail(400, 'invalid'); }
      const [time, id] = cursor ? cursor.split(':') : [null, null];
      const result = await db.prepare(`SELECT id, kind, subject, message, steps, expected, created_at,
        user_id, user_email, status, admin_note, reviewed_at,
        (SELECT CASE WHEN sent_at IS NOT NULL THEN 'sent' WHEN last_error IS NOT NULL THEN 'retry' ELSE 'pending' END
          FROM feedback_mail_queue WHERE report_id = feedback_reports.id) AS mail_status
        FROM feedback_reports
        WHERE (? = 'all' OR status = ?) AND (? = '' OR user_email = ? COLLATE NOCASE OR user_id = ? COLLATE NOCASE)
        AND (? IS NULL OR id = ?)
        AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?))
        ORDER BY created_at DESC, id DESC LIMIT 21`).bind(status, status, account, account, account, reportId, reportId, time, time, time, id).all();
      const rows = result.results, more = rows.length > 20;
      if (more) rows.pop();
      if (!feedbackMailConfigured(env)) {
        for (const row of rows) if (row.mail_status && row.mail_status !== 'sent') row.mail_status = 'unconfigured';
      }
      const last = rows.at(-1);
      return reply(200, { reports: rows, cursor: more && last ? last.created_at + ':' + last.id : null }, origin);
    }
    if (request.method === 'DELETE') {
      let id;
      try {
        const data = await readBody(request);
        if (typeof data?.id !== 'string' || !/^[a-f0-9]{32}$/.test(data.id)) throw Error();
        id = data.id;
      } catch { return fail(400, 'invalid'); }
      const results = await db.batch([
        db.prepare('DELETE FROM feedback_mail_queue WHERE report_id = ?').bind(id),
        db.prepare('DELETE FROM feedback_reports WHERE id = ?').bind(id),
      ]);
      if (!results[1]?.meta?.changes) return fail(404, 'not_found');
      return reply(200, { ok: true }, origin);
    }
    let update;
    try {
      const data = await readBody(request);
      if (!/^[a-f0-9]{32}$/.test(data.id || '') || !statuses.has(data.status)) throw Error();
      update = { id: data.id, status: data.status, note: clean(data.note, 1000) };
    } catch { return fail(400, 'invalid'); }
    const result = await db.prepare(`UPDATE feedback_reports SET status = ?, admin_note = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?`)
      .bind(update.status, update.note, Math.floor(Date.now() / 1000), user.id, update.id).run();
    if (!result.meta?.changes) return fail(404, 'not_found');
    return reply(200, { ok: true }, origin);
  } catch { return fail(503, storageStarted ? 'storage_unavailable' : 'unavailable'); }
}

export async function handleMyFeedback(request, env, fetcher = fetch) {
  const origin = request.headers.get('Origin');
  if (!allowedOrigin(origin)) return reply(403, { error: 'origin' });
  const fail = (status, error) => reply(status, { error }, origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600', Vary: 'Origin',
  } });
  if (request.method !== 'POST') return fail(405, 'method');
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'type');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!env.TRANSFER_DB || !env.TRANSFER_LIMIT || !ip) return fail(503, 'unavailable');
  try {
    if (!(await env.TRANSFER_LIMIT.limit({ key: ip })).success) return fail(429, 'rate');
    let user;
    try { user = await identify(request, false, fetcher); }
    catch (error) { return fail(error.status || 503, error.status === 401 ? 'auth' : error.code || 'unavailable'); }
    if (!user) return fail(401, 'auth');
    let query;
    try { query = await readBody(request); } catch { return fail(400, 'invalid'); }
    const cursor = query?.cursor || '';
    if (typeof cursor !== 'string' || (cursor && !/^\d{1,12}:[a-f0-9]{32}$/.test(cursor))) return fail(400, 'invalid');
    const reportId = query?.id || null;
    if (reportId !== null && (typeof reportId !== 'string' || !/^[a-f0-9]{32}$/.test(reportId))) return fail(400, 'invalid');
    const [time, id] = cursor ? cursor.split(':') : [null, null];
    const result = await env.TRANSFER_DB.prepare(`SELECT id, kind, subject, message, steps, expected, created_at, status
      FROM feedback_reports WHERE user_id = ? AND (? IS NULL OR id = ?)
      AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?))
      ORDER BY created_at DESC, id DESC LIMIT 21`).bind(user.id, reportId, reportId, time, time, time, id).all();
    const rows = result.results, more = rows.length > 20;
    if (more) rows.pop();
    const last = rows.at(-1);
    return reply(200, { owner_id: user.id, reports: rows, cursor: more && last ? last.created_at + ':' + last.id : null }, origin);
  } catch { return fail(503, 'storage_unavailable'); }
}
