const recipient = 'buitrunghuy0808@gmail.com';
const kinds = { problem: 'Bài tập', file: 'File', test: 'Test case', suggestion: 'Góp ý', other: 'Khác' };
const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;

export function feedbackMailConfigured(env) {
  return gmailConfigured(env) || (!!env.FEEDBACK_EMAIL && typeof env.FEEDBACK_FROM === 'string' &&
    env.FEEDBACK_FROM.length <= 254 && emailPattern.test(env.FEEDBACK_FROM));
}

function gmailConfigured(env) {
  return ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN']
    .every(key => typeof env[key] === 'string' && env[key].trim().length > 0);
}

function base64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const utf8 = value => new TextEncoder().encode(value);

export function gmailRawMessage(message, now = new Date()) {
  // VI: Mã hóa tiêu đề theo RFC 2047 và nội dung theo MIME. EN: Encode UTF-8 MIME safely.
  const words = [];
  let word = '';
  for (const character of message.subject.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ')) {
    if (utf8(word + character).length > 42) {
      words.push('=?UTF-8?B?' + base64(utf8(word)) + '?=');
      word = '';
    }
    word += character;
  }
  if (word) words.push('=?UTF-8?B?' + base64(utf8(word)) + '?=');
  const body = base64(utf8(message.text.replace(/\r\n|\r|\n/g, '\r\n'))).match(/.{1,76}/g)?.join('\r\n') || '';
  const mime = ['From: ' + recipient, 'To: ' + recipient, 'Date: ' + now.toUTCString(),
    'Subject: ' + words.join('\r\n '), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64', '', body, ''].join('\r\n');
  return base64(utf8(mime)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendFeedbackGmail(env, message, fetcher = fetch) {
  const options = { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000) };
  const tokenResponse = await fetcher('https://oauth2.googleapis.com/token', { ...options,
    body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }) });
  if (!tokenResponse.ok) throw Error('gmail_authorization_failed');
  const token = await tokenResponse.json();
  if (typeof token.access_token !== 'string' || !token.access_token) throw Error('gmail_authorization_failed');
  const response = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: gmailRawMessage(message) }),
  });
  if (!response.ok) throw Error('gmail_send_failed');
}

export function feedbackMailMessage(report, from) {
  const lines = ['Kính gửi quản trị viên ONLUYENC++,', '', 'Mô tả', report.message,
    '', 'Người gửi: ' + (report.user_email || 'Khách')];
  if (report.steps) lines.push('', 'Cách tái hiện', report.steps);
  if (report.expected) lines.push('', 'Kết quả mong đợi', report.expected);
  lines.push('', 'Xem và xử lý tại https://baitaponluyencode.buitrunghuy20082.workers.dev/ trong mục Quản lý báo cáo.');
  return { from, to: recipient, subject: '[ONLUYENC++] [' + (kinds[report.kind] || 'Khác') + '] ' +
    String(report.subject).replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').slice(0, 120), text: lines.join('\n') };
}

// VI: Khóa ngắn hạn tránh hai lượt gửi đồng thời. EN: Lease pending messages before sending.
export async function deliverFeedbackMail(env, reportId = null, now = Math.floor(Date.now() / 1000)) {
  if (!env.TRANSFER_DB || !feedbackMailConfigured(env)) return;
  const db = env.TRANSFER_DB;
  const rows = reportId ? [{ report_id: reportId }] : (await db.prepare(`SELECT report_id FROM feedback_mail_queue
    WHERE sent_at IS NULL AND next_attempt_at <= ? AND lease_until <= ? ORDER BY next_attempt_at LIMIT 10`)
    .bind(now, now).all()).results;
  for (const row of rows) {
    const lease = await db.prepare(`UPDATE feedback_mail_queue SET lease_until = ?, attempts = attempts + 1
      WHERE report_id = ? AND sent_at IS NULL AND next_attempt_at <= ? AND lease_until <= ? RETURNING attempts`)
      .bind(now + 120, row.report_id, now, now).first();
    if (!lease) continue;
    try {
      const report = await db.prepare('SELECT kind, subject, message, steps, expected, user_email FROM feedback_reports WHERE id = ?')
        .bind(row.report_id).first();
      if (!report) throw Error('missing_report');
      if (gmailConfigured(env)) {
        await sendFeedbackGmail(env, feedbackMailMessage(report, recipient));
      } else {
        await env.FEEDBACK_EMAIL.send(feedbackMailMessage(report, env.FEEDBACK_FROM));
      }
      await db.prepare('UPDATE feedback_mail_queue SET sent_at = ?, lease_until = 0, last_error = NULL WHERE report_id = ?')
        .bind(now, row.report_id).run();
    } catch {
      const delay = Math.min(21600, 60 * 2 ** Math.min(lease.attempts - 1, 9));
      await db.prepare('UPDATE feedback_mail_queue SET next_attempt_at = ?, lease_until = 0, last_error = ? WHERE report_id = ?')
        .bind(now + delay, 'send_failed', row.report_id).run();
    }
  }
}
