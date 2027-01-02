const url = 'https://dcdvtpmihijzbieblwfa.supabase.co';
const key = 'sb_publishable_Fb40gK9h5FiDyJSI05nH0g_TmXM8W-m';
const storageKey = 'sb-dcdvtpmihijzbieblwfa-auth-token';
const historyKey = 'onluyencpp_feedback_history_v1';
const draftsKey = 'onluyencpp_feedback_drafts_v1';
let clientProvider = () => null, standaloneClient;

export function setFeedbackClient(provider) { clientProvider = provider; }

export function storedFeedbackAccount() {
  try {
    const session = JSON.parse(localStorage.getItem(storageKey) || 'null');
    return typeof session?.user?.id === 'string' && session.access_token ? session.user.id : null;
  } catch { return null; }
}

export function clearFeedbackHistory() {
  try { sessionStorage.removeItem(historyKey); } catch { /* Bộ nhớ có thể bị chặn. */ }
}

export function feedbackDrafts() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftsKey) || 'null');
    return saved?.accountId === (storedFeedbackAccount() || 'guest') && Array.isArray(saved.entries)
      ? new Map(saved.entries) : new Map();
  } catch { return new Map(); }
}

export function saveFeedbackDrafts(drafts) {
  try {
    sessionStorage.setItem(draftsKey, JSON.stringify({ accountId: storedFeedbackAccount() || 'guest',
      entries: [...drafts].slice(-10) }));
  } catch { /* Bản nháp trong bộ nhớ của hộp thoại vẫn dùng được. */ }
}

export function clearFeedbackDrafts() {
  try { sessionStorage.removeItem(draftsKey); } catch { /* Bộ nhớ có thể bị chặn. */ }
}

export function cachedFeedbackHistory() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(historyKey) || 'null');
    if (!saved || saved.accountId !== storedFeedbackAccount() || !Array.isArray(saved.reports)) {
      clearFeedbackHistory(); return null;
    }
    return saved;
  } catch { return null; }
}

export function saveFeedbackHistory(accountId, reports, cursor) {
  if (!accountId || accountId !== storedFeedbackAccount()) return;
  try {
    // Chỉ lưu nội dung đã đọc trong tab hiện tại, không lưu ghi chú quản trị.
    const safe = reports.slice(0, 100).map(({ id, kind, subject, message, steps, expected, created_at, status }) =>
      ({ id, kind, subject, message, steps, expected, created_at, status }));
    sessionStorage.setItem(historyKey, JSON.stringify({ accountId, reports: safe,
      cursor: reports.length > 100 ? null : cursor, savedAt: Date.now() }));
  } catch { /* Hết dung lượng thì lịch sử trực tuyến vẫn dùng được. */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === storageKey || event.key === null) {
      cachedFeedbackHistory();
      if (!feedbackDrafts().size) clearFeedbackDrafts();
    }
  });
}

export async function feedbackToken(expectedAccount = null) {
  const checkAccount = session => {
    if (expectedAccount && (storedFeedbackAccount() !== expectedAccount || session?.user?.id !== expectedAccount)) {
      throw Error('Tài khoản đã thay đổi. Hãy đóng và mở lại báo cáo.');
    }
    return session?.access_token || null;
  };
  const client = clientProvider();
  if (client) {
    const { data, error } = await client.auth.getSession();
    if (error) throw Error('Không đọc được phiên đăng nhập. Hãy đăng nhập lại.');
    return checkAccount(data.session);
  }
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { return null; }
  if (!saved?.access_token) return null;
  if (Number(saved.expires_at) > Date.now() / 1000 + 60) return checkAccount(saved);
  try {
    if (!standaloneClient) {
      const sdk = await import('../vendor/supabase/supabase-2.119.0.js');
      standaloneClient = sdk.createClient(url, key);
    }
    const { data, error } = await standaloneClient.auth.getSession();
    if (error || !data.session) throw Error();
    return checkAccount(data.session);
  } catch { throw Error('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại ở trang chính.'); }
}
