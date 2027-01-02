const workerOrigin = 'https://baitaponluyencode.buitrunghuy20082.workers.dev';

export function feedbackEndpoint(location) {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (location.origin === workerOrigin || (loopback && location.port === '8787')) return location.origin + '/api/feedback';
  if (loopback || location.origin === 'https://huybui0808.github.io') return workerOrigin + '/api/feedback';
  throw Error('Hãy mở bản Cloudflare hoặc GitHub Pages để gửi báo cáo.');
}

export function feedbackId() {
  if (!globalThis.crypto?.getRandomValues) throw Error('Trình duyệt chưa hỗ trợ gửi báo cáo an toàn.');
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function feedbackFailure(status, code, management = false) {
  const messages = {
    auth: management ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.' :
      'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để gửi báo cáo.',
    auth_unavailable: management ? 'Chưa xác minh được quyền quản trị. Vui lòng thử lại.' :
      'Chưa xác minh được tài khoản. Vui lòng thử lại.',
    storage_unavailable: management ? 'Chưa truy cập được kho báo cáo. Vui lòng thử lại.' :
      'Chưa xác nhận được báo cáo đã lưu. Hãy thử gửi lại để tránh mất nội dung.',
    origin: 'Địa chỉ website này chưa được phép gửi báo cáo.',
    conflict: 'Mã báo cáo đã được sử dụng. Bạn có thể thử gửi lại với mã mới.',
    rate: 'Bạn gửi quá nhiều lần. Vui lòng thử lại sau.',
    invalid: 'Nội dung chưa hợp lệ. Kiểm tra độ dài và thử lại.',
    forbidden: 'Chỉ Super Admin đang hoạt động được quản lý báo cáo.',
  };
  const message = (Object.hasOwn(messages, code) ? messages[code] : null) || (status === 429 ? messages.rate : status === 401 ? messages.auth :
    status === 404 || status === 405 ? 'Máy chủ chưa hỗ trợ chức năng báo cáo này. Vui lòng thử lại sau.' :
    status === 400 || status === 413 ? messages.invalid : status === 403 ? (management ? messages.forbidden : messages.origin) :
      'Dịch vụ báo cáo tạm thời chưa sẵn sàng (HTTP ' + status + '). Nội dung vẫn được giữ để thử lại.');
  return Object.assign(Error(message), { code: code || (status === 401 ? 'auth' : null) });
}

export async function sendFeedback(report, location, fetcher = fetch, token = null) {
  if (!token) throw feedbackFailure(401, 'auth');
  const endpoint = feedbackEndpoint(location);
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetcher(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify(report), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: controller.signal });
      if (response.ok) {
        const result = await response.json();
        if (!result.ok) throw Error('response');
        return;
      }
    } catch {
      if (attempt === 0) continue;
      throw Error('Mất kết nối. Nội dung vẫn được giữ, bạn có thể thử lại hoặc sao chép.');
    } finally { clearTimeout(timer); }
    if ([502, 503, 504].includes(response.status) && attempt === 0) continue;
    let code;
    try { code = (await response.json()).error; } catch { /* Có thể là phản hồi từ nền tảng. */ }
    throw feedbackFailure(response.status, code);
  }
}
