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

export function validateMessage(recipient, subject, body, file) {
  if (!validRecipient(recipient)) throw new MailError('recipient', 'Nhập email người nhận hợp lệ.');
  if (!subject.trim() || subject.length > 120 || /[\u0000-\u001f\u007f]/.test(subject)) {
    throw new MailError('subject', 'Nhập tiêu đề hợp lệ, tối đa 120 ký tự.');
  }
  if (!body.trim() || body.length > MAX_BODY || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
    throw new MailError('body', 'Nhập nội dung hợp lệ, tối đa 10.000 ký tự.');
  }
  if (file && encoder.encode(file.code).length > MAX_FILE) throw new MailError('size', 'Tệp quá lớn, tối đa 2 MB.');
}

export function composeUrl({ recipient, subject, body }) {
  const url = new URL('https://mail.google.com/mail/');
  url.search = new URLSearchParams({ view: 'cm', fs: '1', to: recipient, su: subject, body });
  return url.href;
}
