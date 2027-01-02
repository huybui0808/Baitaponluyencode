import { safeCppName, composeUrl, mailtoUrl, isMobileMailDevice, validateMessage, defaultMailDraft, recipientList } from './gmail-message.js';
import { relayFilePickerMarkup, offlineRelayMarkup, relayCameraMarkup, initOfflineRelay, renderRelayQr, readRelayQrImage } from './offline-file-relay.js';
import { createOfflineBundle, OFFLINE_MAX_FILE, OFFLINE_MAX_FILES } from './offline-relay-code.js';
import { shareRelayCode, shareStatus } from './share-relay-code.js';

export const RELAY_MAX_FILE = 1024 * 1024;
const MAX_PACKET = RELAY_MAX_FILE + OFFLINE_MAX_FILES * 518 + 3 + 28;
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

// VI: Một gói chứa toàn bộ tệp đã chọn, dùng chung một khóa và mã nhận.
// EN: Encrypt a length-prefixed bundle under a single relay code.
export async function encryptRelayFiles(files, code) {
  if (!Array.isArray(files) || !files.length || files.length > OFFLINE_MAX_FILES) throw Error('Chọn từ 1 đến 20 tệp.');
  if (files.length === 1) return encryptRelayFile(files[0], code);
  const entries = files.map(file => ({ name: encoder.encode(safeCppName(file.name)), data: encoder.encode(String(file.code)) }));
  const size = entries.reduce((sum, file) => sum + file.data.length, 0);
  if (size > RELAY_MAX_FILE || entries.some(file => !file.data.length || !file.name.length || file.name.length > 512)) {
    throw Error('Các tệp phải có nội dung và tổng tối đa 1 MB.');
  }
  const plain = new Uint8Array(3 + entries.reduce((sum, file) => sum + 6 + file.name.length + file.data.length, 0));
  const view = new DataView(plain.buffer); plain[0] = 2; view.setUint16(1, entries.length);
  let offset = 3;
  for (const file of entries) {
    view.setUint16(offset, file.name.length); view.setUint32(offset + 2, file.data.length); offset += 6;
    plain.set(file.name, offset); offset += file.name.length; plain.set(file.data, offset); offset += file.data.length;
  }
  const { id, key, additionalData } = await keys(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, plain));
  const packet = new Uint8Array(iv.length + cipher.length); packet.set(iv); packet.set(cipher, iv.length);
  return { id, packet };
}

async function decryptRelayPlain(packet, code) {
  const bytes = new Uint8Array(packet);
  if (bytes.length < 32 || bytes.length > MAX_PACKET) throw Error('File nhận không hợp lệ.');
  const { id, key, additionalData } = await keys(code);
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData }, key, bytes.slice(12))); }
  catch { throw Error('Không giải mã được file. Kiểm tra mã nhận.'); }
  return plain;
}

export async function decryptRelayFile(packet, code) {
  const files = await decryptRelayFiles(packet, code);
  if (files.length !== 1) throw Error('File nhận không hợp lệ.');
  return files[0];
}

export async function decryptRelayFiles(packet, code) {
  const plain = await decryptRelayPlain(packet, code);
  if (plain.length < 4) throw Error('File nhận không hợp lệ.');
  const view = new DataView(plain.buffer);
  if (plain[0] === 1) {
    const length = view.getUint16(1);
    if (!length || length > 512 || plain.length <= 3 + length || plain.length - 3 - length > RELAY_MAX_FILE) throw Error('File nhận không hợp lệ.');
    return [{ name: safeCppName(decoder.decode(plain.subarray(3, 3 + length))), code: decoder.decode(plain.subarray(3 + length)) }];
  }
  const count = view.getUint16(1), files = []; let offset = 3, size = 0;
  if (plain[0] !== 2 || count < 2 || count > OFFLINE_MAX_FILES) throw Error('Gói nhận không hợp lệ.');
  try {
    for (let i = 0; i < count; i++) {
      if (offset + 6 > plain.length) throw Error();
      const nameLength = view.getUint16(offset), length = view.getUint32(offset + 2); offset += 6; size += length;
      if (!nameLength || nameLength > 512 || !length || size > RELAY_MAX_FILE || offset + nameLength + length > plain.length) throw Error();
      const name = safeCppName(decoder.decode(plain.subarray(offset, offset + nameLength))); offset += nameLength;
      const content = decoder.decode(plain.subarray(offset, offset + length)); offset += length;
      files.push({ name, code: content });
    }
    if (offset !== plain.length) throw Error();
  } catch { throw Error('Gói nhận không hợp lệ.'); }
  return files;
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
      throw Error('Không kết nối được dịch vụ. Bạn có thể chọn Ngoại tuyến để chuyển trực tiếp.');
    }
    if (result.ok) return result;
    if ([502, 503, 504].includes(result.status) && attempt === 0) { await wait(450); continue; }
    if (result.status === 404) throw Error('Mã không tồn tại hoặc đã hết hạn.');
    if (result.status === 429) throw Error('Mạng đang gửi quá nhiều yêu cầu. Vui lòng thử lại sau một phút.');
    if (result.status === 409) throw Error('Hệ thống đang đầy hoặc mã đã tồn tại. Hãy tạo mã mới sau ít phút.');
    if (result.status === 403) throw Error('Địa chỉ trang này chưa hỗ trợ chuyển file.');
    throw Error('Dịch vụ chuyển file chưa sẵn sàng. Hãy thử lại sau.');
  }
}

export function createFileRelayDialog({ readFile, listFiles = () => [readFile()], acceptFiles, downloadFile }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'cpp-transfer-dialog file-relay-dialog';
  dialog.setAttribute('aria-labelledby', 'fileRelayTitle');
  dialog.innerHTML = `
    <div class="cpp-transfer-head"><div class="cpp-transfer-heading"><span class="cpp-transfer-mark" aria-hidden="true">⇄</span>
      <div><span class="cpp-transfer-kicker">ONLUYENC++</span><h2 id="fileRelayTitle">Chuyển bài và tệp C++</h2></div></div>
      <button type="button" class="btn" data-relay-close aria-label="Đóng">×</button></div>
    <div class="file-relay-control"><span class="file-relay-control-label">Thao tác</span>
    <div class="file-relay-tabs" role="group" aria-label="Chọn thao tác">
      <button type="button" class="btn" data-relay-tab="send" aria-pressed="true">Gửi bằng mã</button>
      <button type="button" class="btn" data-relay-tab="receive" aria-pressed="false">Nhận bằng mã</button>
    </div></div>
    ${relayFilePickerMarkup}
    ${offlineRelayMarkup}
    <section data-relay-send>
      <div data-relay-online-send>
      <p class="file-relay-hint">Qua máy chủ dùng một mã ngắn và một QR cho tất cả bài, dùng được 12 giờ. Chọn Ngoại tuyến nếu cần chuyển không có mạng.</p>
      <div class="file-relay-main-actions">
        <button type="button" class="btn file-relay-primary" data-relay-create>Tạo mã file</button>
        <button type="button" class="btn file-relay-gmail" data-relay-gmail aria-expanded="false">Gửi qua Gmail</button>
      </div>
      <form class="file-relay-mail-form" data-relay-mail-form hidden>
        <div class="cpp-transfer-field"><label for="relayMailTo">Email người nhận</label>
          <input id="relayMailTo" type="text" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false"
            maxlength="4096" aria-describedby="relayMailToHint" placeholder="ban@example.com, lop@example.com" required>
          <small id="relayMailToHint" class="file-relay-hint">Ngăn cách các email bằng dấu phẩy hoặc dấu chấm phẩy.</small></div>
        <div class="cpp-transfer-field"><label for="relayMailSubject">Tiêu đề thư</label>
          <input id="relayMailSubject" maxlength="120" required></div>
        <div class="cpp-transfer-field"><label for="relayMailBody">Nội dung thư</label>
          <textarea id="relayMailBody" rows="3" maxlength="10000" required></textarea></div>
        <p class="file-relay-hint" data-relay-mail-hint>Tệp .cpp sẽ được tải về máy. Hãy đính kèm tệp trong Gmail trước khi gửi.</p>
        <a class="btn" data-relay-mail-download download hidden>Tải riêng tệp .cpp</a>
        <button type="submit" class="btn" data-relay-mail-submit>Mở Gmail và tải tệp</button>
        <a class="btn" data-relay-mail-app href="mailto:" hidden>Mở Gmail và tải tệp</a>
        <a data-relay-mail-web target="_blank" rel="noopener noreferrer" hidden>Mở Gmail trên web</a>
      </form>
      <div class="file-relay-result" data-relay-result hidden><span>Giữ kín mã nhận này</span>
        <output data-relay-code></output><p class="file-relay-hint" data-relay-expiry hidden></p>
        <div class="file-relay-qr" data-relay-qr-panel><canvas data-relay-canvas aria-label="Một mã QR cho tất cả bài đã chọn"></canvas>
          <p data-relay-qr-caption></p><button type="button" class="btn" data-relay-save-qr>Lưu mã QR</button></div>
        <button type="button" class="btn" data-relay-copy>Chia sẻ mã</button></div>
      </div>
    </section>
    <section data-relay-receive hidden>
      <div data-relay-online-receive>
      <div class="file-relay-qr-actions">
      <button type="button" class="btn file-relay-scan-button" data-relay-scan aria-controls="relayCameraPanel" aria-expanded="false">
        <span class="file-relay-scan-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/>
          <path d="M8 8h3v3H8zm5 0h3v3h-3zm-5 5h3v3H8zm5 0h3v3h-3z"/>
        </svg></span>
        <span class="file-relay-scan-copy"><b>Quét QR</b><small>Dùng camera</small></span>
      </button>
      <button type="button" class="btn file-relay-scan-button" data-relay-pick-qr>
        <span class="file-relay-scan-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/>
          <path d="m4 17 5-5 4 4 3-3 5 5"/>
        </svg></span>
        <span class="file-relay-scan-copy"><b>Chọn ảnh QR</b><small>Ảnh đã lưu</small></span>
      </button>
      <input type="file" data-relay-qr-input accept="image/png,image/jpeg,image/webp" hidden>
      </div>
      <div data-relay-manual>
        <div class="file-relay-or"><span>Hoặc nhập mã</span></div>
        <div class="cpp-transfer-field"><label for="fileRelayCode">Mã nhận file</label>
          <textarea id="fileRelayCode" rows="2" maxlength="1000" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Mỗi mã trên một dòng"></textarea></div>
        <p class="file-relay-hint">Một mã nhận cho tất cả bài đã chọn. Mã cũ vẫn có thể dán mỗi mã một dòng.</p>
        <button type="button" class="btn file-relay-primary" data-relay-claim>Nhận file</button>
      </div>
      </div>
      <div class="file-relay-result" data-relay-received hidden><span>File đã nhận</span><b data-relay-received-name></b>
        <div class="file-relay-file-list" data-relay-received-list hidden></div>
        <div class="cpp-transfer-actions"><button type="button" class="btn" data-relay-download>Tải .cpp</button>
        <button type="button" class="btn" data-relay-open>Mở trong trình soạn thảo riêng</button></div></div>
    </section>
    ${relayCameraMarkup}
    <p data-relay-status role="status" aria-live="polite"></p>
    <button type="button" class="btn file-relay-fallback" data-relay-fallback hidden>Chuyển sang ngoại tuyến</button>
    <p class="feedback-line"><button type="button" class="feedback-link" data-feedback="file">Báo lỗi chuyển file</button></p>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  let controller, received = [], generatedCodes = [], session = 0;
  const status = (message, tone = 'info') => {
    const el = find('[data-relay-status]'); el.textContent = message; el.dataset.tone = tone;
    find('[data-relay-fallback]').hidden = true;
  };
  function selectedReceived() {
    const checks = [...find('[data-relay-received-list]').querySelectorAll('input')];
    return received.filter((_, index) => checks[index]?.checked);
  }
  function updateReceivedActions() {
    const selected = selectedReceived(), count = selected.length;
    find('[data-relay-download]').disabled = find('[data-relay-open]').disabled = !count;
    find('[data-relay-download]').textContent = count > 1 ? 'Tải file chuyển' : 'Tải .cpp';
  }
  function showReceived(files, append = true) {
    const checks = [...find('[data-relay-received-list]').querySelectorAll('input')];
    const previousSelection = new Map(received.map((file, index) => [file, checks[index]?.checked ?? true]));
    const next = append ? [...received] : [];
    for (const file of files) if (!next.some(old => old.name === file.name && old.code === file.code)) next.push(file);
    const bytes = next.reduce((sum, file) => sum + new TextEncoder().encode(file.code).length, 0);
    if (next.length > OFFLINE_MAX_FILES || bytes > OFFLINE_MAX_FILE) throw Error('Mỗi lượt nhận tối đa 20 tệp và tổng 1 MB.');
    received = next;
    find('[data-relay-received-name]').textContent = received.length === 1 ? received[0].name : received.length + ' tệp';
    const list = find('[data-relay-received-list]'); list.replaceChildren(); list.hidden = received.length < 2;
    for (const file of received) {
      const label = document.createElement('label'), check = document.createElement('input');
      check.type = 'checkbox'; check.checked = previousSelection.get(file) ?? true; check.addEventListener('change', updateReceivedActions);
      label.append(check, document.createTextNode(file.name)); list.append(label);
    }
    find('[data-relay-received]').hidden = false;
    updateReceivedActions();
  }
  async function claimCodes(codes, signal, currentSession = session) {
    const files = [];
    for (const code of codes) {
      const { id } = await keys(code);
      const bytes = await requestRelay('claim', id, '', null, signal);
      files.push(...await decryptRelayFiles(bytes, code));
    }
    if (signal?.aborted || !dialog.open || currentSession !== session) return;
    showReceived(files, false);
    status('Đã đọc ' + files.length + ' tệp. Chọn Mở để sử dụng.');
  }
  const local = initOfflineRelay({ dialog, readFile, listFiles, status, showReceived, onSelectionChange(valid, files) {
    find('[data-relay-gmail]').disabled = !valid;
    if (dialog.open) updateMailDraft(files);
  }, async onOnlineCode(value, signal) {
    const code = normalizeRelayCode(value), currentSession = session;
    const timeout = AbortSignal.timeout(180000);
    const requestSignal = signal ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal) : timeout;
    await claimCodes([code], requestSignal, currentSession);
    if (!requestSignal.aborted && currentSession === session && dialog.open) updateMethod('online');
  } });
  find('[data-relay-scan]').onclick = () => {
    if (find('[data-relay-scan]').getAttribute('aria-expanded') === 'true') { local.stopCamera(); return; }
    if (!navigator.onLine) { status('Cần kết nối mạng để nhận file từ máy chủ.', 'error'); return; }
    status('');
    void local.startCamera(true);
  };
  find('[data-relay-pick-qr]').onclick = () => {
    local.suspend(); find('[data-relay-qr-input]').click();
  };
  find('[data-relay-qr-input]').onchange = event => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || !dialog.open) return;
    void run(async signal => {
      local.suspend();
      find('[data-relay-received]').hidden = true; received = [];
      if (!navigator.onLine) throw Error('Cần kết nối mạng để nhận file từ máy chủ.');
      const text = await readRelayQrImage(file);
      if (signal.aborted) return;
      if (!text.startsWith('ONLR1:')) throw Error('Ảnh không chứa QR nhận file qua máy chủ.');
      await claimCodes([normalizeRelayCode(text.slice(6))], signal);
    });
  };
  let direction = 'send', method = 'online';
  const updateMethod = value => {
    method = value;
    find('[data-relay-online-send]').hidden = find('[data-relay-online-receive]').hidden = value !== 'online';
    find('[data-local-send]').hidden = value !== 'local' || direction !== 'send';
    find('[data-local-receive]').hidden = value !== 'local' || direction !== 'receive';
    for (const button of dialog.querySelectorAll('[data-relay-method]')) {
      button.setAttribute('aria-pressed', String(button.dataset.relayMethod === value));
    }
  };
  for (const button of dialog.querySelectorAll('[data-relay-method]')) button.onclick = () => {
    if (method === button.dataset.relayMethod) return;
    local.suspend();
    updateMethod(button.dataset.relayMethod); status('');
  };
  find('[data-relay-fallback]').onclick = () => { local.suspend(); updateMethod('local'); status(''); };
  window.addEventListener('offline', () => {
    if (dialog.open && method === 'online') {
      status('Đã mất mạng. Bạn có thể chuyển sang ngoại tuyến.');
      find('[data-relay-fallback]').hidden = false;
    }
  });
  const disabledBefore = new Map();
  const busy = value => {
    if (value) {
      for (const el of dialog.querySelectorAll('button:not([data-relay-close]), input, textarea')) {
        disabledBefore.set(el, el.disabled); el.disabled = true;
      }
    } else {
      for (const [el, disabled] of disabledBefore) el.disabled = disabled;
      disabledBefore.clear();
    }
  };
  const mode = value => {
    if (direction !== value) local.suspend();
    direction = value; updateMethod(method);
    find('[data-relay-send]').hidden = value !== 'send';
    find('[data-relay-receive]').hidden = value !== 'receive';
    find('[data-local-files]').hidden = value !== 'send';
    for (const tab of dialog.querySelectorAll('[data-relay-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.relayTab === value));
    status('');
  };
  const run = async fn => {
    if (controller) return;
    const current = new AbortController(); controller = current; busy(true); status('Đang xử lý…');
    const timer = setTimeout(() => current.abort(), 180000);
    try { await fn(current.signal); }
    catch (error) {
      if (dialog.open && controller === current) {
        const message = error.message || 'Không thực hiện được.';
        status(message, 'error');
        if (/kết nối|dịch vụ|thời gian chờ|địa chỉ trang/i.test(message)) find('[data-relay-fallback]').hidden = false;
      }
    }
    finally { clearTimeout(timer); if (controller === current) { controller = null; busy(false); } }
  };
  for (const tab of dialog.querySelectorAll('[data-relay-tab]')) tab.onclick = () => mode(tab.dataset.relayTab);
  const mailForm = find('[data-relay-mail-form]');
  const mailApp = find('[data-relay-mail-app]'), mailWeb = find('[data-relay-mail-web]');
  const mailDownload = find('[data-relay-mail-download]');
  const mobileMail = isMobileMailDevice();
  let mailDefaults = null, mailDownloadUrl = null, mailDownloadFile = null, mailDownloadRequested = false;
  find('[data-relay-mail-submit]').hidden = mobileMail;
  mailApp.hidden = mailWeb.hidden = !mobileMail;
  function updateMailDownload(file) {
    if (file?.code && mailDownloadFile?.code === file.code && mailDownloadFile?.name === file.name) return;
    if (mailDownloadUrl) {
      const oldUrl = mailDownloadUrl;
      setTimeout(() => URL.revokeObjectURL(oldUrl), 60000);
    }
    mailDownloadUrl = mailDownloadFile = null;
    mailDownloadRequested = false;
    mailDownload.hidden = true;
    mailDownload.removeAttribute('href');
    if (typeof file?.code !== 'string' || !file.code.trim()) return;
    mailDownloadUrl = URL.createObjectURL(new Blob([file.code], { type: 'application/octet-stream' }));
    mailDownloadFile = { name: file.name, code: file.code };
    mailDownload.href = mailDownloadUrl;
    mailDownload.download = safeCppName(file.name);
    mailDownload.hidden = false;
  }
  mailDownload.addEventListener('click', () => { mailDownloadRequested = true; });
  function updateMailDraft(files, force = false) {
    const next = defaultMailDraft(files, recipientList(find('#relayMailTo').value).length);
    const subject = find('#relayMailSubject'), body = find('#relayMailBody');
    if (force || !mailDefaults || subject.value === mailDefaults.subject) subject.value = next.subject;
    if (force || !mailDefaults || body.value === mailDefaults.body) body.value = next.body;
    mailDefaults = next;
    updateMailDownload(files[0]);
    const attachment = files.length > 1
      ? 'Tệp .cpp đầu tiên trong danh sách sẽ được tải về. Hãy tự đính kèm các tệp còn lại nếu cần'
      : 'Tệp .cpp sẽ được tải về máy để bạn đính kèm';
    find('[data-relay-mail-hint]').textContent = (mobileMail
      ? 'Liên kết mở ứng dụng email mặc định. Chọn Gmail làm ứng dụng mặc định nếu cần. ' : '') +
      attachment + '. Nếu chưa thấy tệp, hãy bấm Tải riêng tệp .cpp.';
    updateMailLinks();
  }
  const mailValues = () => ({
    recipient: find('#relayMailTo').value.trim(),
    subject: find('#relayMailSubject').value.trim(),
    body: find('#relayMailBody').value.trim()
  });
  const updateMailLinks = () => {
    const values = mailValues();
    mailApp.href = mailtoUrl(values);
    mailWeb.href = composeUrl(values);
  };
  const recipientHint = find('#relayMailToHint'), recipientInput = find('#relayMailTo');
  const clearRecipientError = () => {
    recipientInput.removeAttribute('aria-invalid');
    recipientHint.textContent = 'Ngăn cách các email bằng dấu phẩy hoặc dấu chấm phẩy.';
  };
  const reportMailError = error => {
    if (error.code === 'recipient') {
      recipientInput.setAttribute('aria-invalid', 'true');
      recipientHint.textContent = error.message;
      recipientInput.focus();
    }
    status(error.message || 'Không mở được Gmail.', 'error');
  };
  mailForm.addEventListener('input', event => {
    if (event.target === recipientInput) {
      clearRecipientError();
      updateMailDraft(local.selection());
    }
    updateMailLinks();
  });
  const prepareMail = () => {
    const files = local.selectedFiles(), values = mailValues();
    validateMessage(values.recipient, values.subject, values.body, files[0]);
    updateMailDownload(files[0]);
    updateMailLinks();
    return { files, values };
  };
  const downloadMailFile = file => {
    updateMailDownload(file);
    if (!mailDownloadRequested) mailDownload.click();
    status('Đã yêu cầu mở trình soạn thư. Nếu chưa tải được tệp, hãy bấm Tải riêng tệp .cpp.');
  };
  for (const link of [mailApp, mailWeb]) link.onclick = event => {
    if (!mailForm.reportValidity()) { event.preventDefault(); return; }
    try { const { files } = prepareMail(); downloadMailFile(files[0]); }
    catch (error) { event.preventDefault(); reportMailError(error); }
  };
  find('[data-relay-gmail]').onclick = () => {
    const form = find('[data-relay-mail-form]');
    form.hidden = !form.hidden;
    find('[data-relay-gmail]').setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) { updateMailLinks(); find('#relayMailTo').focus(); }
  };
  mailForm.onsubmit = event => {
    event.preventDefault();
    try {
      const { files, values } = prepareMail();
      if (mobileMail) { downloadMailFile(files[0]); window.location.assign(mailtoUrl(values)); return; }
      const link = document.createElement('a');
      link.href = composeUrl(values);
      link.target = '_blank'; link.rel = 'noopener noreferrer'; link.click();
      downloadMailFile(files[0]);
    } catch (error) { reportMailError(error); }
  };
  find('[data-relay-close]').onclick = () => dialog.close();
  function resetDialog() {
    session++;
    controller?.abort(); controller = null; busy(false); received = []; generatedCodes = [];
    local.reset();
    updateMailDownload(null);
    find('[data-relay-code]').textContent = ''; find('#fileRelayCode').value = '';
    find('[data-relay-expiry]').hidden = true;
    find('[data-relay-result]').hidden = find('[data-relay-received]').hidden = true;
    find('[data-relay-mail-form]').reset();
    clearRecipientError();
    find('[data-relay-mail-form]').hidden = true;
    find('[data-relay-gmail]').setAttribute('aria-expanded', 'false');
    find('[data-relay-open]').textContent = 'Mở trong trình soạn thảo riêng';
  }
  // Sự kiện close đến sau khi đóng. Không xóa trạng thái của hộp vừa mở lại.
  dialog.addEventListener('close', () => { if (!dialog.open) resetDialog(); });
  find('[data-relay-create]').onclick = () => void run(async signal => {
    if (!navigator.onLine) { local.suspend(); updateMethod('local'); status('Đang ngoại tuyến. Bạn có thể tạo mã chứa file trên máy.'); return; }
    find('[data-relay-result]').hidden = true;
    const access = relayAccess(location, globalThis.isSecureContext, !!globalThis.crypto?.subtle);
    if (access.error) throw Error(access.error);
    const files = local.selectedFiles();
    const bytes = files.reduce((sum, file) => sum + new TextEncoder().encode(file.code).length, 0);
    if (!files.length || files.length > OFFLINE_MAX_FILES || bytes > OFFLINE_MAX_FILE || files.some(file => !file.code.length)) {
      throw Error('Chọn từ 1 đến 20 tệp có nội dung, tổng tối đa 1 MB.');
    }
    generatedCodes = [];
    // VI: Mã hiển thị, chia sẻ và QR dùng cùng 26 ký tự, không cần dấu phân nhóm.
    const code = normalizeRelayCode(createRelayCode());
    const { id, packet } = await encryptRelayFiles(files, code);
    const response = await requestRelay('create', id, '', packet, signal);
    let expiresAt = null;
    try { expiresAt = Number((await response.json()).expiresAt); } catch {}
    if (signal.aborted || !dialog.open) return;
    generatedCodes = [{ code, expiresAt }];
    let qrReady = false;
    find('[data-relay-qr-panel]').hidden = true;
    try { await renderRelayQr(find('[data-relay-canvas]'), 'ONLR1:' + code); qrReady = true; }
    catch { /* Mã nhận vẫn dùng được khi thư viện QR chưa tải. */ }
    if (signal.aborted || !dialog.open) return;
    find('[data-relay-code]').textContent = code;
    const expiry = find('[data-relay-expiry]');
    expiry.hidden = !Number.isFinite(expiresAt) || expiresAt <= 0;
    if (!expiry.hidden) expiry.textContent = 'Hết hạn lúc ' + new Date(expiresAt * 1000).toLocaleString('vi-VN') + ' (giờ thiết bị).';
    find('[data-relay-qr-caption]').textContent = 'Một QR · ' + files.length + ' tệp. Máy nhận quét hoặc chọn ảnh QR.';
    find('[data-relay-result]').hidden = false;
    find('[data-relay-qr-panel]').hidden = !qrReady;
    status(qrReady ? 'Đã tạo một QR cho ' + files.length + ' tệp.' : 'Đã tạo mã nhận. Chưa tải được QR, bạn có thể chia sẻ mã.');
  });
  find('[data-relay-save-qr]').onclick = () => {
    find('[data-relay-canvas]').toBlob(blob => {
      if (!blob) { status('Không lưu được ảnh QR.', 'error'); return; }
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'onluyen-chuyen-bai.png'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  };
  find('[data-relay-copy]').onclick = async () => {
    const code = generatedCodes.map(item => item.code).join('\n');
    try { const result = await shareRelayCode(code, find('[data-relay-code]')); if (result !== 'cancelled') status(shareStatus(result)); }
    catch (error) { status(error.message, 'error'); }
  };
  find('[data-relay-claim]').onclick = () => void run(async signal => {
    local.suspend();
    if (!navigator.onLine) { updateMethod('local'); status('Đang ngoại tuyến. Hãy dán mã hoặc chọn ảnh QR.'); return; }
    find('[data-relay-received]').hidden = true; received = [];
    const access = relayAccess(location, globalThis.isSecureContext, !!globalThis.crypto?.subtle);
    if (access.error) throw Error(access.error);
    const codes = [...new Set(find('#fileRelayCode').value.trim().split(/[\n,]+/).filter(Boolean).map(normalizeRelayCode))];
    if (!codes.length || codes.length > OFFLINE_MAX_FILES) throw Error('Nhập từ 1 đến 20 mã nhận.');
    await claimCodes(codes, signal);
  });
  find('[data-relay-download]').onclick = async () => {
    const selected = selectedReceived();
    if (selected.length === 1) { downloadFile(selected[0]); return; }
    if (!selected.length) return;
    try {
      const code = await createOfflineBundle(selected);
      const url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = 'nhieu-tep.onluyen'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) { status(error.message, 'error'); }
  };
  find('[data-relay-open]').hidden = !acceptFiles;
  find('[data-relay-open]').onclick = () => {
    const selected = selectedReceived();
    if (!selected.length) return;
    try {
      if (acceptFiles?.(selected) === false) {
        status('Không mở được trình soạn thảo. Hãy thử tải tệp về máy.', 'error'); return;
      }
      dialog.close();
    } catch (error) { status(error.message, 'error'); }
    finally { updateReceivedActions(); }
  };
  return { open() {
    resetDialog();
    updateMailDraft(local.selection(), true);
    find('[data-relay-result]').hidden = find('[data-relay-received]').hidden = true;
    updateMethod(navigator.onLine ? 'online' : 'local');
    mode('send'); dialog.showModal();
  } };
}
