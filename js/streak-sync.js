// VI: Chỉ giữ dấu mốc luyện tập chưa đồng bộ; không lưu mã nguồn hay đáp án.
// EN: Keep pending study marks only; never store source code or test answers here.
const DB_NAME = "onluyencpp-streak-v1";
const STORE_NAME = "pending_days";
const LOCAL_PREFIX = "onluyencpp_streak_pending_v2:";

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("IndexedDB unavailable"));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
    request.onblocked = () => reject(new Error("IndexedDB blocked"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact(mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      let result;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
      transaction.oncomplete = () => resolve(result);
    });
  } finally {
    db.close();
  }
}

export const pendingStreakDays = {
  async list(userId) {
    // VI: Đọc cả hàng đợi IndexedDB cũ và dấu mốc lưu trực tiếp trên máy.
    // EN: Include the old IndexedDB queue and the immediate local marks.
    let legacy = [];
    try { legacy = await transact("readonly", (store) => store.getAll()); } catch (_) {}
    const entries = new Map(legacy.filter((entry) => entry.userId === userId).map((entry) => [entry.key, entry]));
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(LOCAL_PREFIX)) continue;
        try {
          const entry = JSON.parse(localStorage.getItem(key));
          if (entry?.userId !== userId) continue;
          if (entry.deleted) entries.delete(entry.key);
          else entries.set(entry.key, entry);
        } catch (_) {}
      }
    } catch (_) { /* IndexedDB can still be available when localStorage is blocked. */ }
    return [...entries.values()].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  },
  async put(entry) {
    try { localStorage.setItem(LOCAL_PREFIX + entry.key, JSON.stringify(entry)); }
    catch (_) { await transact("readwrite", (store) => store.put(entry)); }
  },
  async delete(key, userId) {
    try {
      await transact("readwrite", (store) => store.delete(key));
      localStorage.removeItem(LOCAL_PREFIX + key);
    } catch (_) {
      // Keep a tombstone if the old database cannot be opened for cleanup.
      localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify({ key, userId, deleted: true }));
    }
  },
};
