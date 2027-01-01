// VI: Tách bản nháp giữa các tài khoản trên cùng trình duyệt.
// EN: Keep each account's drafts separate on a shared browser.
export function draftId(taskId, userId) {
  return 'v3_' + taskId + ':' + (userId || 'guest');
}

export function legacyDraftKey(storage, task, userId = null) {
  try {
    const guest = userId ? ['cppcode_' + draftId(task.id, null)] : [];
    for (const key of new Set([...guest, 'cppcode_v2_' + task.id, 'cppcode_' + (task.legacyId || task.id)])) {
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
    if (key?.startsWith('onluyencpp_cloud_draft_v1:') && key.endsWith(':' + taskId)) cloudKeys.push(key);
  }
  for (const key of cloudKeys) storage.removeItem(key);
}
