// Chỉ lưu dữ liệu đã mã hóa. Mã nhận và khóa giải mã luôn ở trình duyệt.
export const MAX_RELAY_BYTES = 1024 * 1024 + 512 + 32;
export const RELAY_TTL = 24 * 60 * 60;

const origins = new Set([
  'https://baitaponluyencode.buitrunghuy20082.workers.dev',
  'https://huybui0808.github.io',
]);
function allowedOrigin(origin) {
  if (origins.has(origin)) return true;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.origin === origin;
  } catch { return false; }
}
const idPattern = /^[a-f0-9]{64}$/;
const leasePattern = /^[a-f0-9]{32}$/;
const LEASE_SECONDS = 120;
const response = (status, body, origin) => {
  const headers = new Headers({
    'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin',
  });
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  return new Response(JSON.stringify(body), { status, headers });
};

async function readLimited(request) {
  const declared = request.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_RELAY_BYTES)) throw Error('size');
  if (!request.body) throw Error('size');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RELAY_BYTES) { await reader.cancel(); throw Error('size'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (size < 32) throw Error('size');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes.buffer;
}

async function budget(db, now, unit, period, limit) {
  return db.prepare(`INSERT INTO transfer_budgets (bucket, count, updated_at) VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at
    WHERE count < ? RETURNING count`).bind(unit + ':' + Math.floor(now / period), now, limit).first();
}

export async function cleanFileTransfers(env, now = Math.floor(Date.now() / 1000)) {
  if (!env.TRANSFER_DB) return;
  await env.TRANSFER_DB.batch([
    env.TRANSFER_DB.prepare('DELETE FROM file_transfers WHERE expires_at <= ?').bind(now),
    env.TRANSFER_DB.prepare('DELETE FROM transfer_budgets WHERE updated_at < ?').bind(now - 172800),
  ]);
}

export async function handleFileTransfer(request, env) {
  const origin = request.headers.get('Origin');
  if (!allowedOrigin(origin)) return response(403, { error: 'origin' });
  const fail = (status, error) => response(status, { error }, origin);
  const path = new URL(request.url).pathname;
  if (!['/api/file-transfer/create', '/api/file-transfer/claim', '/api/file-transfer/finish'].includes(path)) return fail(404, 'not_found');
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Transfer-Id, X-Transfer-Lease',
      'Access-Control-Max-Age': '600', 'Cache-Control': 'no-store', 'Vary': 'Origin',
    } });
  }
  if (request.method !== 'POST') return fail(405, 'method');
  if (!env.TRANSFER_DB || !env.TRANSFER_LIMIT || !env.TRANSFER_CREATE_LIMIT) return fail(503, 'unavailable');
  const id = request.headers.get('X-Transfer-Id') || '';
  const lease = request.headers.get('X-Transfer-Lease') || '';
  if (!idPattern.test(id) || (path !== '/api/file-transfer/create' && !leasePattern.test(lease))) return fail(400, 'invalid');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip) return fail(503, 'unavailable');
  try {
    const limit = await env.TRANSFER_LIMIT.limit({ key: ip });
    if (!limit.success) return fail(429, 'rate');
    const now = Math.floor(Date.now() / 1000), db = env.TRANSFER_DB;
    if (path === '/api/file-transfer/create') {
      const createLimit = await env.TRANSFER_CREATE_LIMIT.limit({ key: ip });
      if (!createLimit.success) return fail(429, 'rate');
      if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/octet-stream') return fail(415, 'type');
      let payload;
      try { payload = await readLimited(request); } catch { return fail(413, 'size'); }
      // Một lần tải lại sau khi mất phản hồi vẫn dùng đúng gói mã hóa ban đầu.
      const existing = await db.prepare('SELECT expires_at FROM file_transfers WHERE id = ? AND payload = ? AND expires_at > ?')
        .bind(id, payload, now).first();
      if (existing) return response(201, { expiresAt: existing.expires_at }, origin);
      if (!await budget(db, now, 'minute', 60, 60) || !await budget(db, now, 'day', 86400, 2000)) return fail(429, 'rate');
      const inserted = await db.prepare(`INSERT INTO file_transfers (id, payload, expires_at, lease)
        SELECT ?, ?, ?, NULL WHERE (SELECT COUNT(*) FROM file_transfers) < 200
        ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id, payload, now + RELAY_TTL).first();
      if (!inserted) {
        const retry = await db.prepare('SELECT expires_at FROM file_transfers WHERE id = ? AND payload = ? AND expires_at > ?')
          .bind(id, payload, now).first();
        if (retry) return response(201, { expiresAt: retry.expires_at }, origin);
        return fail(409, 'capacity');
      }
      return response(201, { expiresAt: now + RELAY_TTL }, origin);
    }
    if (path === '/api/file-transfer/claim') {
      // VI: Cho phép nhận lại khi phiên trước bị ngắt. EN: Expire abandoned claims.
      const row = await db.prepare(`UPDATE file_transfers SET lease = ? WHERE id = ? AND expires_at > ?
        AND (lease IS NULL OR lease = ? OR substr(lease, 1, 33) = ? OR length(lease) = 32
          OR (length(lease) > 33 AND CAST(substr(lease, 34) AS INTEGER) <= ?))
        RETURNING payload, expires_at`).bind(lease + ':' + (now + LEASE_SECONDS), id, now, lease, lease + ':', now).first();
      if (!row) return fail(404, 'not_found');
      const bytes = row.payload instanceof ArrayBuffer ? row.payload : Uint8Array.from(row.payload).buffer;
      return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } });
    }
    const removed = await db.prepare('DELETE FROM file_transfers WHERE id = ? AND (lease = ? OR substr(lease, 1, 33) = ?) RETURNING id')
      .bind(id, lease, lease + ':').first();
    if (!removed) return fail(404, 'not_found');
    return response(200, { ok: true }, origin);
  } catch {
    // Không ghi nội dung, mã nhận hoặc mã định danh vào log.
    return fail(503, 'unavailable');
  }
}
