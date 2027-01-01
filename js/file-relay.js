import { safeCppName } from './gmail-message.js';
import { createRelayFilePicker, relayFilePickerMarkup } from './relay-file-picker.js';

export const RELAY_MAX_FILE = 1024 * 1024;
const MAX_PACKET = RELAY_MAX_FILE + 512 + 3 + 28;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const context = 'onluyencpp-file-relay-v1';
const workerOrigin = 'https://baitaponluyencode.buitrunghuy20082.workers.dev';
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

export function normalizeRelayCode(value) {
  const code = String(value).toUpperCase().replace(/[\s-]/g, '');
  if (![20, 26].includes(code.length) || [...code].some(c => !alphabet.includes(c))) throw Error('Mã nhận không hợp lệ.');
  return code;
}

export function createRelayCode() {
  // Chọn từng ký tự độc lập, bảo đảm có cả chữ và số ở vị trí ngẫu nhiên.
  let code;
  do {
    code = randomCode(crypto.getRandomValues(new Uint8Array(26)));
  } while ((code.match(/[2-9]/g) || []).length < 4 || (code.match(/[A-Z]/g) || []).length < 4);
  return [...code.slice(0, 20).match(/.{5}/g), code.slice(20)].join('-');
}
function randomCode(bytes) { return Array.from(bytes, b => alphabet[b & 31]).join(''); }

async function keys(value) {
  if (!globalThis.crypto?.subtle) throw Error('Trình duyệt cần HTTPS hoặc localhost để mã hóa file.');
  const code = normalizeRelayCode(value);
  const id = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(context + ':id:' + code))));
  const material = await crypto.subtle.importKey('raw', encoder.encode(code), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256',
    salt: encoder.encode(context), info: encoder.encode('file-encryption') }, material,
  { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key, additionalData: encoder.encode(context + ':' + id) };
}

export async function encryptRelayFile(file, code) {
  const name = encoder.encode(safeCppName(file.name));
  const data = encoder.encode(String(file.code));
  if (!data.length || data.length > RELAY_MAX_FILE || name.length > 512) throw Error('File phải có nội dung và tối đa 1 MB.');
  const plain = new Uint8Array(3 + name.length + data.length);
  plain[0] = 1;
  new DataView(plain.buffer).setUint16(1, name.length);
  plain.set(name, 3); plain.set(data, 3 + name.length);
  const { id, key, additionalData } = await keys(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plain));
  const packet = new Uint8Array(iv.length + cipher.length);
  packet.set(iv); packet.set(cipher, iv.length);
  return { id, packet };
}

export async function decryptRelayFile(packet, code) {
  const bytes = new Uint8Array(packet);
  if (bytes.length < 32 || bytes.length > MAX_PACKET) throw Error('File nhận không hợp lệ.');
  const { id, key, additionalData } = await keys(code);
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData }, key, bytes.slice(12))); }
  catch { throw Error('Không giải mã được file. Kiểm tra mã nhận.'); }
  const length = new DataView(plain.buffer).getUint16(1);
  if (plain[0] !== 1 || !length || length > 512 || plain.length <= 3 + length || plain.length - 3 - length > RELAY_MAX_FILE) throw Error('File nhận không hợp lệ.');
  const name = decoder.decode(plain.slice(3, 3 + length));
  return { name: safeCppName(name), code: decoder.decode(plain.slice(3 + length)) };
}

export function relayAccess(location, secure, hasCrypto) {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!secure || !hasCrypto) return { error: 'Cần HTTPS hoặc localhost để mã hóa file an toàn.' };
  if (location.origin !== workerOrigin && location.origin !== 'https://huybui0808.github.io' && !loopback) {
    return { error: 'Địa chỉ trang này chưa hỗ trợ chuyển file.' };
  }
  return { origin: location.origin === workerOrigin || (loopback && location.port === '8787') ? location.origin : workerOrigin };
}

async function readPacket(response) {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > MAX_PACKET)) {
    await response.body?.cancel().catch(() => {});
    throw Error('invalid-packet');
  }
  if (!response.body) throw Error('invalid-packet');
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PACKET) { await reader.cancel(); throw Error('invalid-packet'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes.buffer;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function requestRelay(action, id, lease, packet, signal, options = {}) {
  const access = options.access || relayAccess(location, globalThis.isSecureContext, !!globalThis.crypto?.subtle);
  if (access.error) throw Error(access.error);
  const fetcher = options.fetcher || fetch;
  const headers = { 'X-Transfer-Id': id };
  if (lease) headers['X-Transfer-Lease'] = lease;
  if (packet) headers['Content-Type'] = 'application/octet-stream';
  for (let attempt = 0; attempt < 2; attempt++) {
    let result;
    try {
      result = await fetcher(access.origin + '/api/file-transfer/' + action, {
        method: 'POST', headers, body: packet, signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      });
      // Đọc trọn file trong lần thử để có thể thử lại khi mạng đứt giữa chừng.
      if (result.ok && action === 'claim') {
        return await readPacket(result);
      }
    } catch (error) {
      if (error.message === 'invalid-packet') throw Error('File nhận không hợp lệ.');
      if (signal?.aborted) throw Error('Đã hết thời gian chờ. Kiểm tra mạng rồi thử lại.');
      if (attempt === 0) { await wait(450); continue; }
      throw Error('Không kết nối được dịch vụ chuyển file. Kiểm tra mạng rồi thử lại.');
    }
    if (result.ok) return result;
    if ([502, 503, 504].includes(result.status) && attempt === 0) { await wait(450); continue; }
    if (result.status === 404) throw Error('Mã không tồn tại, đã hết hạn hoặc đã được nhận.');
    if (result.status === 429) throw Error('Mạng đang gửi quá nhiều yêu cầu. Vui lòng thử lại sau một phút.');
    if (result.status === 409) throw Error('Hệ thống đang đầy hoặc mã đã tồn tại. Hãy tạo mã mới sau ít phút.');
    if (result.status === 403) throw Error('Địa chỉ trang này chưa hỗ trợ chuyển file.');
    throw Error('Dịch vụ chuyển file chưa sẵn sàng. Hãy thử lại sau.');
  }
}

export function createFileRelayDialog({ readFile, listFiles = () => [readFile()], acceptFile, downloadFile }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'cpp-transfer-dialog file-relay-dialog';
  dialog.setAttribute('aria-labelledby', 'fileRelayTitle');
  dialog.innerHTML = `
    <div class="cpp-transfer-head"><div class="cpp-transfer-heading"><span class="cpp-transfer-mark" aria-hidden="true">⇄</span>
      <div><span class="cpp-transfer-kicker">ONLUYENC++</span><h2 id="fileRelayTitle">Chuyển file C++</h2></div></div>
      <button type="button" class="btn" data-relay-close aria-label="Đóng">×</button></div>
    <div class="file-relay-tabs" role="group" aria-label="Chọn thao tác">
      <button type="button" class="btn" data-relay-tab="send" aria-pressed="true">Gửi bằng mã</button>
      <button type="button" class="btn" data-relay-tab="receive" aria-pressed="false">Nhận bằng mã</button>
    </div>
    <section data-relay-send>
      ${relayFilePickerMarkup}
      <p class="file-relay-hint">File được mã hóa trên máy này. Mã nhận dùng một lần và hết hạn sau 24 giờ.</p>
      <button type="button" class="btn file-relay-primary" data-relay-create>Tạo mã file</button>
      <div class="file-relay-result" data-relay-result hidden><span>Giữ kín mã nhận này</span>
        <output data-relay-code></output><button type="button" class="btn" data-relay-copy>Sao chép mã</button></div>
    </section>
    <section data-relay-receive hidden>
      <div class="cpp-transfer-field"><label for="fileRelayCode">Mã nhận file</label>
        <input id="fileRelayCode" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE-FGHJK-LMNPQ-RSTUV-WXYZ23"></div>
      <p class="file-relay-hint">Nhập mã của từng tệp. Mỗi mã chỉ nhận được một lần.</p>
      <button type="button" class="btn file-relay-primary" data-relay-claim>Nhận file</button>
      <div class="file-relay-result" data-relay-received hidden><span>File đã nhận</span><b data-relay-received-name></b>
        <div class="cpp-transfer-actions"><button type="button" class="btn" data-relay-download>Tải .cpp</button>
        <button type="button" class="btn" data-relay-open>Mở trong trình soạn</button></div></div>
    </section>
    <p data-relay-status role="status" aria-live="polite"></p>
    <p class="feedback-line"><button type="button" class="feedback-link" data-feedback="file">Báo lỗi chuyển file</button></p>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  let controller, received, claimCode = '', lease = '', generatedCodes = [];
  const status = (message, tone = 'info') => {
    const el = find('[data-relay-status]'); el.textContent = message; el.dataset.tone = tone;
  };
  const disabledBefore = new Map();
  const busy = value => {
    if (value) {
      for (const el of dialog.querySelectorAll('button:not([data-relay-close]), input')) {
        disabledBefore.set(el, el.disabled); el.disabled = true;
      }
    } else {
      for (const [el, disabled] of disabledBefore) el.disabled = disabled;
      disabledBefore.clear();
    }
  };
  const picker = createRelayFilePicker({ dialog, onChange(valid) {
    find('[data-relay-create]').disabled = !valid;
    find('[data-relay-result]').hidden = true;
  } });
  const mode = value => {
    find('[data-relay-send]').hidden = value !== 'send';
    find('[data-relay-receive]').hidden = value !== 'receive';
    for (const tab of dialog.querySelectorAll('[data-relay-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.relayTab === value));
    status('');
  };
  const run = async fn => {
    if (controller) return;
    const current = new AbortController(); controller = current; busy(true); status('Đang xử lý…');
    const timer = setTimeout(() => current.abort(), 60000);
    try { await fn(current.signal); }
    catch (error) { if (dialog.open && controller === current) status(error.message || 'Không thực hiện được.', 'error'); }
    finally { clearTimeout(timer); if (controller === current) { controller = null; busy(false); } }
  };
  for (const tab of dialog.querySelectorAll('[data-relay-tab]')) tab.onclick = () => mode(tab.dataset.relayTab);
  find('[data-relay-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    controller?.abort(); controller = null; busy(false); received = null; claimCode = ''; lease = ''; generatedCodes = [];
    find('[data-relay-code]').textContent = ''; find('#fileRelayCode').value = '';
    find('[data-relay-result]').hidden = find('[data-relay-received]').hidden = true;
  });
  find('[data-relay-create]').onclick = () => void run(async signal => {
    find('[data-relay-result]').hidden = true;
    const access = relayAccess(location, globalThis.isSecureContext, !!globalThis.crypto?.subtle);
    if (access.error) throw Error(access.error);
    const files = picker.files();
    generatedCodes = [];
    for (const file of files) {
      const code = createRelayCode();
      const { id, packet } = await encryptRelayFile(file, code);
      await requestRelay('create', id, '', packet, signal);
      if (signal.aborted || !dialog.open) return;
      generatedCodes.push({ name: safeCppName(file.name), code });
      find('[data-relay-code]').textContent = generatedCodes.length === 1 ? code : generatedCodes.map(item => item.name + ' — ' + item.code).join('\n');
      find('[data-relay-result]').hidden = false;
    }
    status('Đã tạo ' + generatedCodes.length + ' mã. Hãy gửi mã tương ứng cho máy nhận.');
  });
  find('[data-relay-copy]').onclick = async () => {
    const code = generatedCodes.map(item => item.code).join('\n');
    try { await navigator.clipboard.writeText(code); status('Đã sao chép mã nhận.'); }
    catch { status('Không sao chép được. Hãy ghi lại mã đang hiển thị.', 'error'); }
  };
  find('[data-relay-claim]').onclick = () => void run(async signal => {
    find('[data-relay-received]').hidden = true; received = null;
    const access = relayAccess(location, globalThis.isSecureContext, !!globalThis.crypto?.subtle);
    if (access.error) throw Error(access.error);
    const code = normalizeRelayCode(find('#fileRelayCode').value);
    if (claimCode !== code) { claimCode = code; lease = hex(crypto.getRandomValues(new Uint8Array(16))); }
    const { id } = await keys(code);
    const bytes = await requestRelay('claim', id, lease, null, signal);
    const file = await decryptRelayFile(bytes, code);
    if (signal.aborted || !dialog.open) return;
    received = file;
    find('[data-relay-received-name]').textContent = file.name;
    find('[data-relay-received]').hidden = false;
    try { await requestRelay('finish', id, lease, null, signal); status('Đã nhận file. Mã đã được thu hồi.'); }
    catch { if (dialog.open && !signal.aborted) status('Đã nhận file. Chưa xác nhận được việc thu hồi mã.'); }
  });
  find('[data-relay-download]').onclick = () => { if (received) downloadFile(received); };
  find('[data-relay-open]').hidden = !acceptFile;
  find('[data-relay-open]').onclick = () => { if (received && acceptFile?.(received) !== false) dialog.close(); };
  return { open() {
    generatedCodes = [];
    picker.reset(readFile(), listFiles());
    find('[data-local-files]').hidden = false;
    find('[data-relay-result]').hidden = find('[data-relay-received]').hidden = true;
    mode('send'); dialog.showModal();
  } };
}
