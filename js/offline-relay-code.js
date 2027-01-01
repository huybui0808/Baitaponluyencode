import { safeCppName } from './gmail-message.js';

export const OFFLINE_MAX_FILE = 1024 * 1024;
const MAX_RAW = OFFLINE_MAX_FILE + 515;
const MAX_CODE = 1401000;
export const OFFLINE_MAX_FILES = 20;
const MAX_BUNDLE_RAW = OFFLINE_MAX_FILE + OFFLINE_MAX_FILES * 518 + 3;
const MAX_BUNDLE_CODE = Math.ceil(MAX_BUNDLE_RAW * 4 / 3) + 100;
const FRAME_SIZE = 700, MAX_FRAMES = 64;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function checksum(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unbase64(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw Error('Mã ngoại tuyến không hợp lệ.');
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  } catch { throw Error('Mã ngoại tuyến không hợp lệ.'); }
}

async function transform(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) { await reader.cancel(); throw Error('Tệp vượt quá giới hạn.'); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

export async function createOfflineCode(file, { compress = true } = {}) {
  const name = encoder.encode(safeCppName(file.name)), content = encoder.encode(String(file.code));
  if (!content.length || content.length > OFFLINE_MAX_FILE || name.length > 512) {
    throw Error('File phải có nội dung và tối đa 1 MB.');
  }
  const raw = new Uint8Array(3 + name.length + content.length);
  raw[0] = 1;
  new DataView(raw.buffer).setUint16(1, name.length);
  raw.set(name, 3); raw.set(content, 3 + name.length);
  let payload = raw, format = 'u';
  if (compress && typeof CompressionStream !== 'undefined') {
    try {
      const compressed = await transform(raw, new CompressionStream('gzip'), MAX_RAW + 1024);
      if (compressed.length < raw.length) { payload = compressed; format = 'g'; }
    } catch { /* Vẫn tạo mã không nén khi trình duyệt không hỗ trợ. */ }
  }
  return 'ONL1.' + format + '.' + checksum(raw) + '.' + base64(payload);
}

export async function readOfflineCode(input) {
  if (typeof input !== 'string' || input.length > MAX_CODE + 4096) throw Error('Mã ngoại tuyến quá dài.');
  const code = input.replace(/\s/g, '');
  const match = /^ONL1\.([ug])\.([a-f0-9]{8})\.([A-Za-z0-9_-]+)$/.exec(code);
  if (!match || code.length > MAX_CODE) throw Error('Mã ngoại tuyến không hợp lệ.');
  let raw = unbase64(match[3]);
  if (match[1] === 'g') {
    if (typeof DecompressionStream === 'undefined') throw Error('Trình duyệt chưa hỗ trợ đọc mã nén này.');
    try { raw = await transform(raw, new DecompressionStream('gzip'), MAX_RAW); }
    catch { throw Error('Không đọc được mã nén hoặc tệp vượt quá 1 MB.'); }
  }
  if (raw.length < 5 || raw.length > MAX_RAW || raw[0] !== 1 || checksum(raw) !== match[2]) {
    throw Error('Mã bị thiếu hoặc đã thay đổi. Hãy nhận lại file.');
  }
  const length = new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint16(1);
  if (!length || length > 512 || raw.length <= 3 + length || raw.length - 3 - length > OFFLINE_MAX_FILE) {
    throw Error('Tệp trong mã không hợp lệ.');
  }
  try {
    return { name: safeCppName(decoder.decode(raw.subarray(3, 3 + length))),
      code: decoder.decode(raw.subarray(3 + length)) };
  } catch { throw Error('Nội dung file không phải UTF-8 hợp lệ.'); }
}

// VI: Gói nhiều tệp theo độ dài byte để giữ nguyên nội dung UTF-8.
// EN: Length-prefixed files preserve source text without JSON escaping overhead.
export async function createOfflineBundle(files, { compress = true } = {}) {
  if (!Array.isArray(files) || !files.length || files.length > OFFLINE_MAX_FILES) throw Error('Chọn từ 1 đến 20 tệp.');
  if (files.length === 1) return createOfflineCode(files[0], { compress });
  const entries = files.map(file => ({ name: encoder.encode(safeCppName(file.name)), code: encoder.encode(String(file.code)) }));
  const size = entries.reduce((sum, file) => sum + file.code.length, 0);
  if (!size || size > OFFLINE_MAX_FILE || entries.some(file => !file.code.length || file.name.length > 512)) {
    throw Error('Các tệp phải có nội dung và tổng mã nguồn tối đa 1 MB.');
  }
  const raw = new Uint8Array(3 + entries.reduce((sum, file) => sum + 6 + file.name.length + file.code.length, 0));
  const view = new DataView(raw.buffer); raw[0] = 2; view.setUint16(1, entries.length);
  let offset = 3;
  for (const file of entries) {
    view.setUint16(offset, file.name.length); view.setUint32(offset + 2, file.code.length); offset += 6;
    raw.set(file.name, offset); offset += file.name.length; raw.set(file.code, offset); offset += file.code.length;
  }
  let payload = raw, format = 'u';
  if (compress && typeof CompressionStream !== 'undefined') {
    try {
      const compressed = await transform(raw, new CompressionStream('gzip'), MAX_BUNDLE_RAW + 1024);
      if (compressed.length < raw.length) { payload = compressed; format = 'g'; }
    } catch { /* Mã không nén vẫn dùng được. */ }
  }
  return 'ONL2.' + format + '.' + checksum(raw) + '.' + base64(payload);
}

export async function readOfflineBundle(input) {
  if (typeof input !== 'string' || input.length > MAX_BUNDLE_CODE + 4096) throw Error('Mã ngoại tuyến quá dài.');
  const code = input.replace(/\s/g, '');
  if (code.startsWith('ONL1.')) return [await readOfflineCode(code)];
  const match = /^ONL2\.([ug])\.([a-f0-9]{8})\.([A-Za-z0-9_-]+)$/.exec(code);
  if (!match || code.length > MAX_BUNDLE_CODE) throw Error('Mã ngoại tuyến không hợp lệ.');
  let raw = unbase64(match[3]);
  if (match[1] === 'g') {
    if (typeof DecompressionStream === 'undefined') throw Error('Trình duyệt chưa hỗ trợ đọc mã nén này.');
    try { raw = await transform(raw, new DecompressionStream('gzip'), MAX_BUNDLE_RAW); }
    catch { throw Error('Không đọc được mã nén hoặc gói vượt quá giới hạn.'); }
  }
  if (raw.length < 3 || raw.length > MAX_BUNDLE_RAW || raw[0] !== 2 || checksum(raw) !== match[2]) {
    throw Error('Mã bị thiếu hoặc đã thay đổi. Hãy nhận lại file.');
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), count = view.getUint16(1);
  if (count < 2 || count > OFFLINE_MAX_FILES) throw Error('Số tệp trong mã không hợp lệ.');
  const files = []; let offset = 3, size = 0;
  try {
    for (let i = 0; i < count; i++) {
      if (offset + 6 > raw.length) throw Error();
      const nameLength = view.getUint16(offset), length = view.getUint32(offset + 2); offset += 6; size += length;
      if (!nameLength || nameLength > 512 || !length || size > OFFLINE_MAX_FILE || offset + nameLength + length > raw.length) throw Error();
      const name = safeCppName(decoder.decode(raw.subarray(offset, offset + nameLength))); offset += nameLength;
      const content = decoder.decode(raw.subarray(offset, offset + length)); offset += length;
      files.push({ name, code: content });
    }
    if (offset !== raw.length) throw Error();
  } catch { throw Error('Tệp trong gói không hợp lệ.'); }
  return files;
}

export async function readOfflineCodes(input) {
  // Mỗi mã trên một dòng; vẫn cho phép xuống dòng trong một mã dài.
  if (typeof input !== 'string' || input.length > MAX_BUNDLE_CODE * 2 + 4096) throw Error('Mã ngoại tuyến quá dài.');
  const groups = input.trim().split(/\s+(?=ONL[12]\.[ug]\.)/).filter(Boolean);
  if (!groups.length || groups.length > OFFLINE_MAX_FILES) throw Error('Chọn tối đa 20 mã.');
  const files = (await Promise.all(groups.map(readOfflineBundle))).flat();
  if (files.length > OFFLINE_MAX_FILES) throw Error('Chọn tối đa 20 tệp.');
  return files;
}

export function offlineQrFrames(code) {
  const total = Math.ceil(code.length / FRAME_SIZE);
  if (!total || total > MAX_FRAMES) return null;
  const id = checksum(encoder.encode(code));
  return Array.from({ length: total }, (_, i) =>
    ['ONLQ1', id, i + 1, total, code.slice(i * FRAME_SIZE, (i + 1) * FRAME_SIZE)].join('.'));
}

export function createQrCollector() {
  let id = '', total = 0, parts = new Map();
  return {
    reset() { id = ''; total = 0; parts = new Map(); },
    add(text) {
      const match = /^ONLQ1\.([a-f0-9]{8})\.(\d{1,2})\.(\d{1,2})\.([A-Za-z0-9_.-]{1,700})$/.exec(text);
      if (!match) throw Error('Đây không phải QR chuyển file ONLUYENC++.');
      const [, nextId, indexText, totalText, part] = match;
      const index = Number(indexText), count = Number(totalText);
      if (count < 1 || count > MAX_FRAMES || index < 1 || index > count) throw Error('Khung QR không hợp lệ.');
      if (id && (id !== nextId || total !== count)) throw Error('QR thuộc file khác. Hãy đặt lại để nhận file mới.');
      if (parts.has(index) && parts.get(index) !== part) throw Error('Khung QR bị thay đổi. Hãy đặt lại.');
      id = nextId; total = count; parts.set(index, part);
      if (parts.size !== total) return { received: parts.size, total };
      const code = Array.from({ length: total }, (_, i) => parts.get(i + 1)).join('');
      if (checksum(encoder.encode(code)) !== id) throw Error('Các khung QR chưa khớp. Hãy đặt lại.');
      return { received: total, total, code };
    },
  };
}
