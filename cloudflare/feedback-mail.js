const recipient = 'buitrunghuy0808@gmail.com';
const kinds = { problem: 'Bài tập', file: 'File', test: 'Test case', suggestion: 'Góp ý', other: 'Khác' };
const emailPattern = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;

export function feedbackMailConfigured(env) {
  return !!env.FEEDBACK_EMAIL && typeof env.FEEDBACK_FROM === 'string' &&
    env.FEEDBACK_FROM.length <= 254 && emailPattern.test(env.FEEDBACK_FROM);
}

export function feedbackMailMessage(report, from) {
  const lines = ['Kính gửi quản trị viên ONLUYENC++,', '', 'Mô tả', report.message,
    '', 'Vị trí: ' + report.context, 'Người gửi: ' + (report.user_email || 'Khách')];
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
      const report = await db.prepare('SELECT kind, subject, message, steps, expected, context, user_email FROM feedback_reports WHERE id = ?')
        .bind(row.report_id).first();
      if (!report) throw Error('missing_report');
      await env.FEEDBACK_EMAIL.send(feedbackMailMessage(report, env.FEEDBACK_FROM));
      await db.prepare('UPDATE feedback_mail_queue SET sent_at = ?, lease_until = 0, last_error = NULL WHERE report_id = ?')
        .bind(now, row.report_id).run();
    } catch {
      const delay = Math.min(21600, 60 * 2 ** Math.min(lease.attempts - 1, 9));
      await db.prepare('UPDATE feedback_mail_queue SET next_attempt_at = ?, lease_until = 0, last_error = ? WHERE report_id = ?')
        .bind(now + delay, 'send_failed', row.report_id).run();
    }
  }
}
