const encoder = new TextEncoder();
const MAX_BODY = 10000;
const MAX_FILE = 2 * 1024 * 1024;
class MailError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function truncateText(value, limit) {
  let result = '';
  for (const character of String(value)) {
    if (result.length + character.length > limit) break;
    result += character;
  }
  return result;
}

export function safeCppName(name) {
  let clean = String(name || 'main.cpp')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '_')
    .replace(/[\ud800-\udfff]/gu, '_').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  const extension = clean.match(/\.cpp$/i)?.[0] || '.cpp';
  clean = clean.replace(/\.cpp$/i, '').trim().replace(/[. ]+$/, '');
  if (!clean) clean = 'main';
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(clean)) clean = '_' + clean;
  return (truncateText(clean, 100 - extension.length).replace(/[. ]+$/, '') || 'main') + extension;
}

export function validRecipient(value) {
  if (value.length > 254 || !/^[a-zA-Z0-9.!#$%&'*+/=?^_{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(value)) return false;
  const [local, domain] = value.split('@');
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    domain.split('.').every(label => label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'));
}

export function recipientList(value) {
  const seen = new Set();
  return String(value || '').trim().split(/[\s,;]+/).filter(Boolean).filter(address => {
    const key = address.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export function validateMessage(recipient, subject, body, file) {
  const recipients = recipientList(recipient);
  if (!recipients.length || recipients.some(address => !validRecipient(address))) {
    throw new MailError('recipient', 'Nhập các email hợp lệ, cách nhau bằng dấu phẩy hoặc dấu chấm phẩy.');
  }
  if (!subject.trim() || subject.length > 120 || /[\u0000-\u001f\u007f]/.test(subject)) {
    throw new MailError('subject', 'Nhập tiêu đề hợp lệ, tối đa 120 ký tự.');
  }
  if (!body.trim() || body.length > MAX_BODY || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
    throw new MailError('body', 'Nhập nội dung hợp lệ, tối đa 10.000 ký tự.');
  }
  if (file && encoder.encode(file.code).length > MAX_FILE) throw new MailError('size', 'Tệp quá lớn, tối đa 2 MB.');
}

function mailTaskLabel(file) {
  const id = Number(file?.id);
  const title = truncateText(String(file?.title || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(), 200);
  return file?.isTask && Number.isSafeInteger(id) && id > 0
    ? 'Bài ' + id + (title ? ' · ' + title : '') : '';
}

export function defaultMailDraft(file, recipientCount = 1) {
  const greeting = recipientCount > 1 ? 'Kính gửi các bạn,' : 'Kính gửi bạn,';
  const addressee = recipientCount > 1 ? 'các bạn' : 'bạn';
  const closing = 'Trân trọng,\n[Chỗ ký tên]';
  if (Array.isArray(file)) {
    if (!file.length) return { subject: '', body: '' };
    if (file.length === 1) return defaultMailDraft(file[0], recipientCount);
    const allTasks = file.every(item => Boolean(mailTaskLabel(item)));
    const kind = allTasks ? 'bài' : 'tệp';
    const preview = file.slice(0, 4).map(item => allTasks ? String(Number(item.id)) : safeCppName(item.name));
    if (file.length > preview.length) preview.push('…');
    const lines = file.map(item => '- ' + (mailTaskLabel(item) || safeCppName(item.name)) +
      (mailTaskLabel(item) ? ' (' + safeCppName(item.name) + ')' : ''));
    return {
      subject: truncateText('ONLUYENC++ · ' + file.length + ' ' + kind + ' C++ (' + preview.join(', ') + ')', 120),
      body: greeting + '\n\nTôi gửi ' + addressee + ' danh sách ' + file.length + ' ' + kind + ' C++ đã chọn.\n' +
        lines.join('\n') + '\n\n' + closing
    };
  }
  const name = safeCppName(file?.name);
  const task = mailTaskLabel(file);
  const subject = truncateText('ONLUYENC++ · ' + (task || name), 120);
  const body = task
    ? greeting + '\n\nTôi gửi ' + addressee + ' mã nguồn C++ cho ' + task + '.\nTên tệp: ' + name + '.\n\n' + closing
    : greeting + '\n\nTôi gửi ' + addressee + ' tệp C++ ' + name + '.\n\n' + closing;
  return { subject, body };
}

export function composeUrl({ recipient, subject, body }) {
  const url = new URL('https://mail.google.com/mail/u/0/');
  url.search = new URLSearchParams({ view: 'cm', fs: '1', tf: '1', to: recipientList(recipient).join(','), su: subject, body });
  return url.href;
}

export function mailtoUrl({ recipient, subject, body }) {
  const address = recipientList(recipient).map(value => encodeURIComponent(value).replace(/%40/i, '@')).join(',');
  const lines = body.replace(/\r\n|\r|\n/g, '\r\n');
  return 'mailto:' + address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(lines);
}

export function isMobileMailDevice(device = globalThis.navigator) {
  return Boolean(device?.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(device?.userAgent || '') ||
    (device?.platform === 'MacIntel' && device.maxTouchPoints > 1));
}
