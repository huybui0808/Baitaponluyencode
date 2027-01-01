import { safeCppName } from './gmail-message.js';
import { OFFLINE_MAX_FILE, OFFLINE_MAX_FILES } from './offline-relay-code.js';

const key = 'onluyencpp_editor_transfer_v1';
function validate(files) {
  if (!Array.isArray(files) || !files.length || files.length > OFFLINE_MAX_FILES) throw Error('Số tệp không hợp lệ.');
  let size = 0;
  return files.map(file => {
    if (typeof file?.code !== 'string' || !file.code.length) throw Error('Tệp không có nội dung.');
    size += new TextEncoder().encode(file.code).length;
    if (size > OFFLINE_MAX_FILE) throw Error('Tổng mã nguồn tối đa 1 MB.');
    return { name: safeCppName(file.name), code: file.code };
  });
}

// VI: Chỉ chuyển mã qua bộ nhớ của thẻ, không đưa mã nguồn vào URL.
// EN: Keep source out of URLs and open it in a separate editor tab.
export function openTransferredFiles(files) {
  let data;
  try { data = JSON.stringify(validate(files)); } catch { return false; }
  const url = new URL('./editor.html', location.href);
  const tab = window.open('', '_blank');
  if (tab) {
    try {
      tab.sessionStorage.setItem(key, data);
      tab.opener = null;
      tab.location.replace(url.href);
      return true;
    } catch { tab.close(); }
  }
  // Khi trình duyệt chặn thẻ mới, dùng cùng thẻ và giữ nguyên bản nháp bài tập.
  try { sessionStorage.setItem(key, data); location.assign(url.href); return true; }
  catch { return false; }
}

export function takeTransferredFiles() {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const files = validate(JSON.parse(raw));
    sessionStorage.removeItem(key);
    return files;
  } catch { return []; }
}
