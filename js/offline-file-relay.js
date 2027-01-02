import { createOfflineBundle, readOfflineCodes, offlineSingleQr, offlineCompactQr, readCompactQr, createQrCollector, OFFLINE_MAX_FILE, OFFLINE_MAX_FILES } from './offline-relay-code.js';
import { safeCppName } from './gmail-message.js';
import { createRelayFilePicker } from './relay-file-picker.js';
import { shareRelayCode, shareStatus } from './share-relay-code.js';
import { createQrScanGate, createQrSquareTracker, qrSquare } from './qr-scan-visual.js';
import { createQrCameraMotion, qrMotionPixels, QR_MOTION_SIZE } from './qr-camera-motion.js';
export { relayFilePickerMarkup } from './relay-file-picker.js';

export const offlineRelayMarkup = `
  <div class="file-relay-control"><span class="file-relay-control-label">Cách chuyển</span>
  <div class="file-relay-tabs" role="group" aria-label="Phương thức chuyển">
    <button type="button" class="btn" data-relay-method="online" aria-pressed="true">Qua máy chủ</button>
    <button type="button" class="btn" data-relay-method="local" aria-pressed="false">Ngoại tuyến</button>
  </div></div>
  <section data-local-send hidden>
    <details class="file-relay-compat">
      <summary>Tùy chọn tương thích</summary>
      <label><input type="checkbox" data-local-plain> Tạo mã không nén</label>
      <small>Dùng khi máy nhận không đọc được mã nén. Mã không nén có thể dài hơn.</small>
      <label><input type="checkbox" data-local-legacy-qr> QR tương thích phiên bản cũ</label>
      <small>Chỉ dùng được khi mã chứa tối đa 700 ký tự.</small>
    </details>
    <button type="button" class="btn file-relay-primary" data-local-create>Tạo mã ngoại tuyến</button>
    <div class="file-relay-result" data-local-result hidden>
      <label for="localRelayCode">Mã chứa file</label>
      <textarea id="localRelayCode" rows="3" readonly spellcheck="false"></textarea>
      <div class="cpp-transfer-actions">
        <button type="button" class="btn" data-local-copy>Chia sẻ mã</button>
        <button type="button" class="btn" data-local-save>Tải file chuyển</button>
        <button type="button" class="btn" data-local-qr aria-expanded="false">Hiện mã QR</button>
        <button type="button" class="btn" data-local-save-qr hidden>Lưu mã QR</button>
      </div>
      <p class="file-relay-hint" data-local-qr-unavailable hidden>Gói quá lớn cho một QR. Hãy tải file chuyển hoặc dùng Qua máy chủ để nhận bằng một QR.</p>
      <div class="file-relay-qr" data-local-qr-panel hidden>
        <canvas data-local-canvas aria-label="Mã QR chuyển file"></canvas>
        <p data-local-frame role="status"></p>
        <p data-local-qr-version>Máy nhận cần phiên bản mới để đọc QR tối ưu này.</p>
        <div class="cpp-transfer-actions" data-local-controls hidden>
          <button type="button" class="btn" data-local-prev>Khung trước</button>
          <button type="button" class="btn" data-local-next>Khung sau</button>
          <button type="button" class="btn" data-local-pause aria-pressed="false">Tự chạy</button>
        </div>
      </div>
    </div>
    <p class="file-relay-hint">Mã và file chuyển chứa mã nguồn có thể đọc được. Chỉ chia sẻ với người bạn tin cậy.</p>
  </section>
  <section data-local-receive hidden>
    <div class="cpp-transfer-field"><label for="localRelayInput">Mã ngoại tuyến</label>
      <textarea id="localRelayInput" rows="3" spellcheck="false" placeholder="Dán mã ONL1 hoặc ONL2, mỗi mã trên một dòng"></textarea></div>
    <button type="button" class="btn file-relay-primary" data-local-read>Đọc mã</button>
    <div class="cpp-transfer-actions">
      <button type="button" class="btn" data-local-pick>Chọn file hoặc ảnh QR</button>
      <button type="button" class="btn" data-local-camera aria-controls="relayCameraPanel" aria-expanded="false">Quét camera</button>
    </div>
    <input type="file" data-local-input multiple accept=".onluyen,.cpp,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden>
    <button type="button" class="btn" data-local-reset hidden>Đặt lại quét QR</button>
  </section>`;

export const relayCameraMarkup = `
  <div class="file-relay-qr file-relay-camera-panel" id="relayCameraPanel" data-local-camera-panel role="region" aria-label="Camera quét QR" hidden>
      <div class="file-relay-camera-head"><div><b>Quét mã QR</b><p>Hướng camera vào mã của máy gửi.</p></div>
        <button type="button" class="btn" data-local-stop>Dừng camera</button></div>
      <div class="file-relay-scanner" data-scan-view>
        <video data-local-video autoplay playsinline muted></video>
        <div class="file-relay-scan-guide" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path class="scan-edge" d="M23 2H77 M98 23V77 M77 98H23 M2 77V23"/>
            <path class="scan-under" d="M2 19V2H19 M81 2H98V19 M98 81V98H81 M19 98H2V81"/>
            <path class="scan-halo" d="M2 19V2H19 M81 2H98V19 M98 81V98H81 M19 98H2V81"/>
            <path class="scan-corner" d="M2 19V2H19 M81 2H98V19 M98 81V98H81 M19 98H2V81"/>
            <path class="scan-core" d="M2 16V2H16 M84 2H98V16 M98 84V98H84 M16 98H2V84"/>
            <path class="scan-ticks" d="M23 2H28 M72 2H77 M98 23V28 M98 72V77 M77 98H72 M28 98H23 M2 77V72 M2 28V23"/>
          </svg>
          <span class="file-relay-scan-beam"></span>
        </div>
        <div class="file-relay-scan-result" data-scan-result hidden>
          <b aria-hidden="true"><svg viewBox="0 0 24 24"><path class="scan-check" d="m5 12 4.5 4.5L19 7"/>
            <path class="scan-cross" d="m6 6 12 12M18 6 6 18"/></svg></b><span></span>
          <button type="button" class="file-relay-scan-retry" data-scan-retry aria-label="Thử quét lại" hidden>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.2 6M20 4v7h-7"/></svg>
          </button>
        </div>
      </div>
      <p data-scan-hint role="status">Đưa toàn bộ mã QR vào khung.</p>
  </div>`;

const scripts = new Map();
function loadScript(name, globalName) {
  if (globalThis[globalName]) return Promise.resolve(globalThis[globalName]);
  if (!scripts.has(name)) {
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('../vendor/qr/' + name, import.meta.url).href;
      script.onload = () => globalThis[globalName] ? resolve(globalThis[globalName]) : reject(Error('Không tải được thư viện QR.'));
      script.onerror = () => { script.remove(); reject(Error('Không tải được thư viện QR.')); };
      document.head.append(script);
    }).catch(error => { scripts.delete(name); throw error; });
    scripts.set(name, promise);
  }
  return scripts.get(name);
}

function packetFile(code, name) {
  return new File([code], safeCppName(name).replace(/\.cpp$/i, '') + '.onluyen', { type: 'text/plain;charset=utf-8' });
}

function saveFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a'); link.href = url; link.download = file.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function paintRelayQr(canvas, text, generator) {
  const mode = text.startsWith('ONLQ2:') || text.startsWith('ONLR1:') ? 'Alphanumeric' : 'Byte';
  const qr = generator(0, 'M'); qr.addData(text, mode); qr.make();
  const count = qr.getModuleCount(), margin = 4;
  const scale = Math.max(1, Math.floor(600 / (count + margin * 2)));
  canvas.width = canvas.height = (count + margin * 2) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = '#000';
  for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) {
    if (qr.isDark(row, col)) ctx.fillRect((col + margin) * scale, (row + margin) * scale, scale, scale);
  }
}

export async function renderRelayQr(canvas, text) {
  const generator = await loadScript('qrcode-generator-1.4.4.js', 'qrcode');
  paintRelayQr(canvas, text, generator);
}

export function initOfflineRelay({ dialog, readFile, listFiles, status, showReceived, onOnlineCode }) {
  const find = selector => dialog.querySelector(selector);
  const collectors = new Map(), completed = new Set();
  let packet = null, frames = null, frameIndex = 0, timer = null, stream = null, scanFrame = null, qrWorker = null, cameraController = null;
  let generation = 0, cameraGeneration = 0, qrGenerator = null;
  const video = find('[data-local-video]');
  const picker = createRelayFilePicker({ dialog, onChange(valid) {
    generation++; packet = frames = null; stopFrames(); setQrVisible(false);
    find('[data-local-create]').disabled = find('[data-relay-create]').disabled = !valid;
    find('[data-local-result]').hidden = find('[data-relay-result]').hidden = true;
  } });
  function refreshFiles() {
    picker.reset(readFile(), listFiles());
  }
  function selectedFiles() { return picker.files(); }
  function localQrFrame(code) {
    return find('[data-local-legacy-qr]').checked
      ? (code.length <= 700 ? offlineSingleQr(code) : null) : offlineCompactQr(code);
  }
  function updateQrAvailability() {
    const legacy = find('[data-local-legacy-qr]').checked;
    const available = Boolean(localQrFrame(find('#localRelayCode').value));
    find('[data-local-qr]').hidden = !available;
    const hint = find('[data-local-qr-unavailable]');
    hint.textContent = legacy ? 'Mã quá dài cho QR bản cũ. Bỏ chọn tùy chọn tương thích hoặc tải file chuyển.'
      : 'Gói quá lớn cho một QR. Hãy tải file chuyển hoặc dùng Qua máy chủ để nhận bằng một QR.';
    hint.hidden = available;
    find('[data-local-qr-version]').hidden = legacy;
  }
  function resetCollectors() { collectors.clear(); completed.clear(); }
  function stopCamera() {
    cameraGeneration++;
    cameraController?.abort(); cameraController = null;
    delete dialog.dataset.cameraMode;
    find('[data-local-camera]').setAttribute('aria-expanded', 'false');
    find('[data-relay-scan]').setAttribute('aria-expanded', 'false');
    cancelAnimationFrame(scanFrame); scanFrame = null;
    qrWorker?.terminate(); qrWorker = null;
    stream?.getTracks().forEach(track => track.stop()); stream = null;
    video.srcObject = null; find('[data-local-camera-panel]').hidden = true;
    const view = find('[data-scan-view]');
    delete view.dataset.state;
    find('[data-scan-result]').hidden = true;
    find('[data-scan-retry]').hidden = true;
    find('[data-scan-retry]').onclick = null;
  }
  function updateFrameControls() {
    const multiple = Boolean(frames && frames.length > 1);
    find('[data-local-controls]').hidden = !multiple;
    find('[data-local-prev]').disabled = !multiple || frameIndex === 0;
    find('[data-local-next]').disabled = !multiple || frameIndex === frames.length - 1;
    const play = find('[data-local-pause]');
    play.textContent = timer ? 'Tạm dừng' : 'Tự chạy';
    play.setAttribute('aria-pressed', String(Boolean(timer)));
    find('[data-local-frame]').setAttribute('aria-live', timer ? 'off' : 'polite');
  }
  function stopFrames() { clearInterval(timer); timer = null; updateFrameControls(); }
  function suspend() {
    generation++; stopCamera(); stopFrames();
  }
  function reset() {
    generation++; stopCamera(); stopFrames(); resetCollectors();
    find('[data-local-reset]').hidden = true;
    packet = frames = qrGenerator = null; frameIndex = 0;
    setQrVisible(false);
    find('[data-local-result]').hidden = find('[data-local-qr-panel]').hidden = true;
    find('#localRelayCode').value = find('#localRelayInput').value = find('[data-local-input]').value = '';
    refreshFiles();
  }
  function drawFrame() {
    if (!frames || !qrGenerator) return;
    paintRelayQr(find('[data-local-canvas]'), frames[frameIndex], qrGenerator);
    find('[data-local-frame]').textContent = 'QR ' + (frameIndex + 1) + '/' + frames.length;
    updateFrameControls();
  }
  function setQrVisible(visible) {
    find('[data-local-qr-panel]').hidden = !visible;
    find('[data-local-save-qr]').hidden = !visible;
    const toggle = find('[data-local-qr]');
    toggle.textContent = visible ? 'Ẩn mã QR' : 'Hiện mã QR';
    toggle.setAttribute('aria-expanded', String(visible));
  }
  function advance(step, wrap = false) {
    if (!frames) return;
    frameIndex = wrap ? (frameIndex + step + frames.length) % frames.length
      : Math.max(0, Math.min(frames.length - 1, frameIndex + step));
    drawFrame();
  }
  function playFrames() {
    stopFrames();
    if (frames?.length > 1) timer = setInterval(() => advance(1, true), 1400);
    updateFrameControls();
  }
  async function receiveCode(code, version = generation) {
    const files = await readOfflineCodes(code);
    if (version !== generation || !dialog.open) return;
    showReceived(files);
    status('Đã đọc ' + files.length + ' tệp ngoại tuyến. Chọn tệp để tải hoặc mở.');
  }
  async function acceptQr(text, version, onlineOnly = false, signal) {
    if (text.startsWith('ONLR1:')) {
      await onOnlineCode(text.slice(6), signal);
      return true;
    }
    if (onlineOnly) throw Error('Hãy quét QR được tạo ở mục Qua máy chủ.');
    if (text.startsWith('ONLQ2:')) {
      await receiveCode(readCompactQr(text), version);
      return true;
    }
    const id = /^ONLQ1\.([a-f0-9]{8})\./.exec(text)?.[1];
    if (!id) throw Error('Đây không phải QR chuyển file ONLUYENC++.');
    if (completed.has(id)) return true;
    if (!collectors.has(id)) {
      if (collectors.size + completed.size >= OFFLINE_MAX_FILES) throw Error('Chỉ nhận tối đa 20 mã QR mỗi lượt.');
      collectors.set(id, createQrCollector());
    }
    const result = collectors.get(id).add(text);
    find('[data-local-reset]').hidden = false;
    status('Đã quét ' + result.received + '/' + result.total + ' khung QR của một mã.');
    if (result.code) {
      await receiveCode(result.code, version);
      if (version === generation) { collectors.delete(id); completed.add(id); }
      return true;
    }
    return false;
  }
  find('[data-local-create]').onclick = async () => {
    const version = ++generation;
    stopFrames(); find('[data-local-result]').hidden = find('[data-local-qr-panel]').hidden = true;
    try {
      const files = selectedFiles();
      const code = await createOfflineBundle(files, { compress: !find('[data-local-plain]').checked });
      if (version !== generation || !dialog.open) return;
      packet = packetFile(code, files.length === 1 ? files[0].name : 'nhieu-tep.cpp'); find('#localRelayCode').value = code;
      find('[data-local-result]').hidden = false;
      setQrVisible(false);
      updateQrAvailability();
      status('Đã tạo mã ngoại tuyến trên thiết bị.');
    } catch (error) { if (version === generation) status(error.message, 'error'); }
  };
  find('[data-local-legacy-qr]').onchange = () => {
    generation++; stopFrames(); frames = null; setQrVisible(false);
    if (find('#localRelayCode').value) updateQrAvailability();
  };
  find('[data-local-copy]').onclick = async () => {
    const field = find('#localRelayCode');
    try { const result = await shareRelayCode(field.value, field); if (result !== 'cancelled') status(shareStatus(result)); }
    catch (error) { status(error.message, 'error'); }
  };
  find('[data-local-save]').onclick = () => { if (packet) saveFile(packet); };
  find('[data-local-save-qr]').onclick = () => {
    const canvas = find('[data-local-canvas]');
    canvas.toBlob(blob => {
      if (!blob) { status('Không lưu được ảnh QR.', 'error'); return; }
      saveFile(new File([blob], 'onluyen-qr-' + (frameIndex + 1) + '.png', { type: 'image/png' }));
      status('Đã yêu cầu lưu ảnh QR hiện tại.');
    }, 'image/png');
  };
  find('[data-local-qr]').onclick = async () => {
    const version = generation;
    if (!find('[data-local-qr-panel]').hidden) { stopFrames(); setQrVisible(false); return; }
    try {
      const frame = localQrFrame(find('#localRelayCode').value);
      if (!frame) throw Error('Gói quá lớn cho một QR. Hãy dùng file chuyển.');
      frames = [frame];
      qrGenerator = await loadScript('qrcode-generator-1.4.4.js', 'qrcode');
      if (version !== generation || !dialog.open) return;
      frameIndex = 0; drawFrame(); setQrVisible(true);
      stopFrames();
    } catch (error) { if (version === generation) status(error.message, 'error'); }
  };
  find('[data-local-prev]').onclick = () => { stopFrames(); advance(-1); };
  find('[data-local-next]').onclick = () => { stopFrames(); advance(1); };
  find('[data-local-pause]').onclick = () => {
    if (timer) stopFrames();
    else playFrames();
  };
  find('[data-local-read]').onclick = async () => {
    const version = generation;
    try { await receiveCode(find('#localRelayInput').value, version); }
    catch (error) { if (version === generation) status(error.message, 'error'); }
  };
  find('[data-local-pick]').onclick = () => find('[data-local-input]').click();
  find('[data-local-input]').onchange = async event => {
    const files = [...event.target.files], version = generation;
    event.target.value = '';
    if (!files.length) return;
    if (files.length > 64) { status('Chọn tối đa 64 ảnh hoặc tệp mỗi lượt.', 'error'); return; }
    const errors = [];
    for (const file of files) try {
      if (version !== generation || !dialog.open) return;
      if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
        if (file.size > 8 * 1024 * 1024) throw Error('Ảnh QR tối đa 8 MB.');
        const decode = await loadScript('jsQR-1.4.0.js', 'jsQR');
        const bitmap = await createImageBitmap(file);
        let image;
        try {
          const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        } finally { bitmap.close(); }
        const result = decode(image.data, image.width, image.height);
        if (!result) throw Error('Không tìm thấy QR trong ảnh.');
        if (version === generation) await acceptQr(result.data, version);
      } else {
        if (file.size > 1450000) throw Error('File chuyển quá lớn.');
        if (/\.cpp$/i.test(file.name)) {
          if (file.size > OFFLINE_MAX_FILE) throw Error('File C++ tối đa 1 MB.');
          const code = await file.text();
          if (!code || version !== generation || !dialog.open) return;
          showReceived([{ name: safeCppName(file.name), code }]); status('Đã đọc file C++ trên thiết bị.');
        } else if (/\.onluyen$/i.test(file.name)) {
          await receiveCode(await file.text(), version);
        } else throw Error('Hãy chọn file .onluyen, .cpp hoặc ảnh QR.');
      }
    } catch (error) { errors.push(file.name + ': ' + error.message); }
    if (errors.length && version === generation) status(errors.join(' · '), 'error');
  };
  async function startCamera(onlineOnly = false) {
    stopCamera();
    const current = cameraGeneration, version = generation;
    const currentController = new AbortController(); cameraController = currentController;
    find(onlineOnly ? '[data-relay-scan]' : '[data-local-camera]').setAttribute('aria-expanded', 'true');
    const active = () => current === cameraGeneration && version === generation && dialog.open;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera cần HTTPS hoặc localhost. Bạn có thể chọn ảnh QR.');
      let opened;
      try {
        opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
          facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 },
          frameRate: { ideal: 60, max: 60 },
        } });
      } catch (error) {
        if (!['OverconstrainedError', 'NotFoundError'].includes(error.name)) throw error;
        opened = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      if (!active()) {
        opened.getTracks().forEach(track => track.stop()); return;
      }
      stream = opened; video.srcObject = stream; find('[data-local-camera-panel]').hidden = false;
      dialog.dataset.cameraMode = onlineOnly ? 'online' : 'local';
      if (onlineOnly) find('[data-local-camera-panel]').scrollIntoView({ block: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      const decode = await loadScript('jsQR-1.4.0-onlscan1.js', 'onlQrDecoder');
      if (!active()) return;
      await video.play();
      if (!active()) return;
      if (typeof decode.scanFrame !== 'function') throw Error('Không tải được bộ quét QR. Hãy thử lại.');
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
      const view = find('[data-scan-view]'), hint = find('[data-scan-hint]');
      const badge = find('[data-scan-result]'), retry = find('[data-scan-retry]'), gate = createQrScanGate();
      const guide = view.querySelector('.file-relay-scan-guide'), tracker = createQrSquareTracker();
      const motion = createQrCameraMotion(), motionCanvas = document.createElement('canvas');
      motionCanvas.width = motionCanvas.height = QR_MOTION_SIZE;
      const motionCtx = motionCanvas.getContext('2d', { willReadFrequently: true });
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      let busy = false, inFlight = false, failedId = '', nativeDetector = null, nativePending = false;
      let lastSample = -Infinity, lastDetail = performance.now(), lastDecoded = -Infinity;
      let lastInvert = -Infinity, lastNative = -Infinity, lastVideoTime = -1;
      let lastLocated = -Infinity, candidateSince = 0, decodedText = '', flight = null;
      let motionPixels = null, lastMotion = -Infinity, motionVideoTime = -1;
      let wasLocked = false, lastScanPulse = -Infinity;
      if (typeof globalThis.BarcodeDetector?.getSupportedFormats === 'function') {
        void BarcodeDetector.getSupportedFormats().then(formats => {
          if (active() && formats.includes('qr_code')) nativeDetector = new BarcodeDetector({ formats: ['qr_code'] });
        }).catch(() => {});
      }
      const vibrate = pattern => {
        try { if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern); } catch { /* Thiết bị có thể chặn rung. */ }
      };
      const setScanState = (state, label = '') => {
        const previous = view.dataset.state;
        if (state) view.dataset.state = state;
        else delete view.dataset.state;
        badge.hidden = state !== 'success' && state !== 'error';
        badge.querySelector('span').textContent = label;
        retry.hidden = state !== 'error';
        hint.textContent = label || 'Đưa toàn bộ mã QR vào khung.';
        if (state !== previous && state === 'success') vibrate(45);
        if (state !== previous && state === 'error') vibrate([65, 45, 65]);
      };
      retry.onclick = () => {
        if (failedId) collectors.delete(failedId);
        failedId = ''; gate.reset(); tracker.reset(); motion.reset(); busy = false; candidateSince = 0;
        lastLocated = lastDecoded = -Infinity; decodedText = ''; setScanState('');
      };
      const check = async text => {
        busy = true; failedId = ''; setScanState('scanning', 'Đang kiểm tra QR…');
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (!active()) return;
        const now = performance.now();
        if (decodedText !== text || (now - lastDecoded > 1100 && now - lastLocated > 900)) {
          busy = false; gate.reset(); setScanState(''); return;
        }
        try {
          const complete = await acceptQr(text, version, onlineOnly, currentController.signal);
          if (!active()) return;
          setScanState('success', complete ? 'Đã nhận tệp' : 'Đã nhận khung QR');
          await new Promise(resolve => setTimeout(resolve, 850));
          if (!active()) return;
          if (complete) { stopCamera(); return; }
          busy = false; setScanState('');
        } catch (error) {
          if (!active()) return;
          busy = false; gate.reject(text);
          failedId = /^ONLQ1\.([a-f0-9]{8})\./.exec(text)?.[1] || '';
          setScanState('error', error.message || 'QR không hợp lệ.');
        }
      };
      const receive = (result, sample = null) => {
        if (!active() || !result) return;
        const now = performance.now();
        const box = sample && result.corners && motion.confirm(qrSquare(result.corners, sample.resolution),
          sample.pixels, sample.time, sample.previousBox, motionPixels, now);
        if (box && tracker.confirm(box, now)) {
          if (!candidateSince || now - lastLocated >= 900) candidateSince = now;
          lastLocated = now;
        }
        if (typeof result.data !== 'string') return;
        lastDecoded = now; decodedText = result.data;
        if (gate.take(result.data, now, busy)) void check(result.data);
      };
      const disableWorker = worker => {
        if (qrWorker !== worker) return;
        worker.terminate(); qrWorker = null; inFlight = false; flight = null; lastVideoTime = -1;
      };
      try {
        const worker = new Worker(new URL('../workers/qr-square-worker.js', import.meta.url));
        qrWorker = worker;
        worker.onmessage = ({ data }) => {
          if (!active() || qrWorker !== worker) return;
          inFlight = false;
          const sample = flight; flight = null;
          if (data.error) { disableWorker(worker); return; }
          receive(data.result, sample);
        };
        worker.onerror = event => { event.preventDefault(); disableWorker(worker); };
      } catch { qrWorker = null; }
      const frame = now => {
        if (!active()) return;
        scanFrame = requestAnimationFrame(frame);
        // VI: Theo dõi chuyển động độc lập với tốc độ giải mã QR.
        if (video.readyState >= 2 && video.videoWidth && video.videoHeight &&
            video.currentTime !== motionVideoTime && now - lastMotion >= 32) {
          lastMotion = now; motionVideoTime = video.currentTime;
          try {
            const side = Math.min(video.videoWidth, video.videoHeight);
            motionCtx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2,
              side, side, 0, 0, QR_MOTION_SIZE, QR_MOTION_SIZE);
            motionPixels = qrMotionPixels(motionCtx.getImageData(0, 0, QR_MOTION_SIZE, QR_MOTION_SIZE).data);
            if (tracker.predict(motion.advance(motionPixels, now), now)) lastLocated = now;
          } catch { /* Camera chưa cung cấp khung hình hợp lệ. */ }
        }
        const square = tracker.sample(now, reducedMotion.matches);
        const half = square.size / 2;
        guide.style.transform = 'translate3d(' + (square.x - half) * 100 + '%,' +
          (square.y - half) * 100 + '%,0) scale(' + square.size + ')';
        if (square.locked && !wasLocked && now - lastScanPulse > 1500 &&
            view.dataset.state !== 'success' && view.dataset.state !== 'error') {
          vibrate(18); lastScanPulse = now;
        }
        wasLocked = square.locked;
        if (!square.locked) candidateSince = 0;
        if (square.locked && candidateSince && !busy && view.dataset.state !== 'error' &&
            now - Math.max(candidateSince, lastDecoded) >= 1500) {
          setScanState('error', 'Không đọc được QR. Hãy đưa mã vào đủ sáng rồi thử lại.');
        }
        if (square.locked && !busy && !view.dataset.state) setScanState('scanning', 'Đang quét QR…');
        if (!square.locked && !busy && view.dataset.state === 'scanning') setScanState('');
        if (inFlight || video.readyState < 2 || !video.videoWidth || !video.videoHeight ||
            video.currentTime === lastVideoTime || now - lastSample < (qrWorker ? 160 : 280)) return;
        lastSample = now; lastVideoTime = video.currentTime;
        try {
          // VI: Quét vùng camera vuông cố định, tăng độ phân giải định kỳ cho mã dày.
          const side = Math.min(video.videoWidth, video.videoHeight);
          const detailed = now - lastDetail >= (qrWorker ? 1300 : 3000) && now - lastDecoded > 800;
          if (detailed) lastDetail = now;
          const resolution = Math.min(side, qrWorker ? (detailed ? 1000 : 560) : (detailed ? 640 : 420));
          if (canvas.width !== resolution || canvas.height !== resolution) canvas.width = canvas.height = resolution;
          ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2,
            side, side, 0, 0, resolution, resolution);
          if (nativeDetector && !nativePending && now - lastNative >= 500) {
            nativePending = true; lastNative = now;
            void nativeDetector.detect(canvas).then(codes => {
              if (!active() || performance.now() - now > 350) return;
              const code = codes.filter(c => c.rawValue)
                .sort((a, b) => b.boundingBox.width * b.boundingBox.height - a.boundingBox.width * a.boundingBox.height)[0];
              if (code) receive({ data: code.rawValue });
            }).catch(() => { nativeDetector = null; }).finally(() => { nativePending = false; });
          }
          const image = ctx.getImageData(0, 0, resolution, resolution);
          const invert = now - lastInvert >= 900;
          if (invert) lastInvert = now;
          const sample = { resolution, pixels: motionPixels, time: lastMotion, previousBox: motion.snapshot() };
          if (qrWorker) {
            inFlight = true;
            flight = sample;
            try {
              qrWorker.postMessage({ pixels: image.data.buffer, width: resolution, height: resolution, invert },
                [image.data.buffer]);
            } catch { disableWorker(qrWorker); }
          } else {
            const result = decode.scanFrame(image.data, resolution, resolution, { decode: true, invert });
            if (result) receive(result, sample);
          }
        } catch (error) { status(error.message, 'error'); }
      };
      scanFrame = requestAnimationFrame(frame);
    } catch (error) {
      if (current === cameraGeneration) {
        stopCamera();
        const message = error.name === 'NotAllowedError'
          ? 'Camera bị chặn. Hãy mở quyền Camera trong cài đặt trang web rồi thử lại, hoặc chọn ảnh QR.'
          : error.name === 'NotReadableError' ? 'Không mở được camera. Hãy đóng ứng dụng đang dùng camera rồi thử lại.'
          : error.name === 'NotFoundError' ? 'Không tìm thấy camera. Bạn có thể chọn ảnh QR.' : error.message;
        status(message, 'error');
      }
    }
  }
  find('[data-local-camera]').onclick = () => void startCamera();
  find('[data-local-stop]').onclick = stopCamera;
  find('[data-local-reset]').onclick = () => {
    stopCamera(); resetCollectors(); find('[data-local-reset]').hidden = true; status('Đã đặt lại quét QR.');
  };
  return { reset, suspend, selectedFiles, startCamera, stopCamera };
}
