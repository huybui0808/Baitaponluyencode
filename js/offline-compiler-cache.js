// VI: Hiển thị tình trạng lưu compiler để người dùng biết khi nào có thể chạy ngoại tuyến.
// EN: Report readiness only after all compiler assets are in Cache Storage.
export function prepareOfflineCompiler(onStatus = () => {}) {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') {
    onStatus('unavailable'); return;
  }
  navigator.serviceWorker.register('./sw.js').then(() => {
    navigator.storage?.persist?.().catch(() => {});
    return navigator.serviceWorker.ready;
  }).then(registration => {
    if (!registration.active) throw Error('Service worker chưa sẵn sàng.');
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      onStatus(data.state, data);
      if (data.state !== 'loading') channel.port1.close();
    };
    onStatus('loading');
    registration.active.postMessage({ type: 'prepare-offline-compiler' }, [channel.port2]);
  }).catch(() => onStatus('unavailable'));
}

export function initOfflineCompilerStatus() {
  const label = document.querySelector('[data-offline-compiler-status]');
  const retry = document.querySelector('[data-offline-compiler-retry]');
  const update = (state, progress = {}) => {
    if (!label || !retry) return;
    const messages = {
      loading: 'Đang lưu bộ biên dịch để dùng ngoại tuyến' + (progress.total ? ' (' + progress.done + '/' + progress.total + ' tệp)' : '') + '…',
      ready: 'Bộ biên dịch đã sẵn sàng dùng ngoại tuyến.',
      incomplete: 'Chưa lưu đủ bộ biên dịch. Hãy kết nối mạng và thử lại.',
      unavailable: 'Trình duyệt chưa hỗ trợ lưu bộ biên dịch ngoại tuyến.'
    };
    label.textContent = messages[state] || ''; retry.hidden = state !== 'incomplete';
    label.dataset.state = state;
  };
  const start = () => prepareOfflineCompiler(update);
  retry?.addEventListener('click', start);
  window.addEventListener('online', start);
  start();
}
