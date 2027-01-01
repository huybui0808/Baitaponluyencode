const encoder = new TextEncoder();
export const REPORT_ADDRESS = 'buitrunghuy0808@gmail.com';
export const REPORT_SUBJECT = 'ONLUYENC++ - Báo lỗi gửi file';
export const MAX_BODY = 10000;
export const MAX_FILE = 2 * 1024 * 1024;

export class MailError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function truncateText(value, limit) {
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

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const wrap = bytes => base64(bytes).match(/.{1,76}/g)?.join('\r\n') || '';

function mimeSubject(subject) {
  const words = [];
  let part = '', size = 0;
  for (const character of subject) {
    const length = encoder.encode(character).length;
    if (size + length > 42) {
      words.push('=?UTF-8?B?' + base64(encoder.encode(part)) + '?=');
      part = ''; size = 0;
    }
    part += character; size += length;
  }
  if (part) words.push('=?UTF-8?B?' + base64(encoder.encode(part)) + '?=');
  return words.join('\r\n ');
}

// VI: Tạo thư UTF-8, chỉ thêm tệp khi người gửi chọn gửi mã nguồn.
export function gmailRaw({ recipient, subject, body, file }) {
  validateMessage(recipient, subject, body, file);
  const headers = ['To: ' + recipient, 'Date: ' + new Date().toUTCString(), 'Subject: ' + mimeSubject(subject), 'MIME-Version: 1.0'];
  const bodyPart = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(encoder.encode(body))];
  let mime;
  if (file) {
    const boundary = 'onluyencpp_' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
    const name = safeCppName(file.name);
    const encodedName = encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    const asciiName = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    mime = [...headers, 'Content-Type: multipart/mixed; boundary="' + boundary + '"', '',
      '--' + boundary, ...bodyPart, '--' + boundary,
      'Content-Type: application/octet-stream; name="' + asciiName + '"',
      'Content-Disposition: attachment;\r\n filename="' + asciiName + '";\r\n filename*=UTF-8\'\'' + encodedName,
      'Content-Transfer-Encoding: base64', '', wrap(encoder.encode(file.code)), '--' + boundary + '--', ''].join('\r\n');
  } else {
    mime = [...headers, ...bodyPart, ''].join('\r\n');
  }
  return base64(encoder.encode(mime)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function composeUrl({ recipient, subject, body }) {
  const url = new URL('https://mail.google.com/mail/');
  url.search = new URLSearchParams({ view: 'cm', fs: '1', to: recipient, su: subject, body });
  return url.href;
}

export function reportBody(issue) {
  return 'Kính gửi quản trị viên ONLUYENC++,\n\nMình gặp lỗi khi gửi file C++.\nMô tả thêm: \n\nMã lỗi: ' +
    (issue || 'chua-xac-dinh') + '\n\nTrân trọng.';
}
