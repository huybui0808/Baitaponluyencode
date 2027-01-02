// VI: Tách bản nháp giữa các tài khoản trên cùng trình duyệt.
// EN: Keep each account's drafts separate on a shared browser.
export function draftId(taskId, userId) {
  return 'v3_' + taskId + ':' + (userId || 'guest');
}

export const offlineDraftOwnerKey = 'onluyencpp_last_draft_owner_v1';
export const authStorageKey = 'sb-dcdvtpmihijzbieblwfa-auth-token';
export const MAX_LOCAL_DRAFT_STORAGE = 4 * 1024 * 1024;

// VI: Ước lượng dung lượng localStorage theo UTF-16, gồm cả bản khôi phục.
// EN: Reserve space for other site data and never evict an unverified draft.
export function setManagedDraft(storage, name, value) {
  if (storage.isIndexedDB) { storage.setItem(name, value); return; }
  const managed = key => /^(?:cppcode_v3_|onluyencpp_cloud_draft_v1:|onluyencpp_draft_recovery_v1:)/.test(key || '');
  const old = storage.getItem(name);
  if (old === value) return;
  let size = 0;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== name && managed(key)) size += 2 * (key.length + (storage.getItem(key) || '').length);
  }
  const next = 2 * (name.length + value.length);
  const previous = old === null ? 0 : 2 * (name.length + old.length);
  if (size + next > MAX_LOCAL_DRAFT_STORAGE && next > previous)
    throw Error('Đã đầy dung lượng bản nháp trên máy. Hãy tải code hoặc xóa bản khôi phục cũ.');
  storage.setItem(name, value);
}

// VI: UUID ghi nhớ riêng không đủ để mở bản nháp của tài khoản.
// EN: Offline access requires a matching, unexpired cached browser session.
export function offlineDraftAccount(storage, now = Date.now()) {
  try {
    const owner = storage.getItem(offlineDraftOwnerKey);
    const session = JSON.parse(storage.getItem(authStorageKey) || 'null');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(owner || '') ||
        session?.user?.id !== owner || typeof session.access_token !== 'string' ||
        !session.access_token || !Number.isFinite(Number(session.expires_at)) ||
        Number(session.expires_at) * 1000 <= now) return null;
    return owner;
  } catch { return null; }
}

export function legacyDraftKey(storage, task, userId = null) {
  // Bản cũ không có chủ sở hữu xác minh được. Không hiển thị trong tài khoản.
  if (userId) return null;
  try {
    for (const key of new Set(['cppcode_v2_' + task.id, 'cppcode_' + (task.legacyId || task.id)])) {
      if (storage.getItem(key) !== null) return key;
    }
  } catch { /* Bộ nhớ trình duyệt có thể bị chặn. */ }
  return null;
}

export function clearTaskDrafts(storage, taskId) {
  const prefix = 'cppcode_v3_' + taskId + ':';
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
  const cloudKeys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if ((key?.startsWith('onluyencpp_cloud_draft_v1:') || key?.startsWith('onluyencpp_draft_recovery_v1:')) &&
        key.endsWith(':' + taskId)) cloudKeys.push(key);
  }
  for (const key of cloudKeys) storage.removeItem(key);
}
