// VI: IndexedDB giữ bản nháp; localStorage cũ được giữ nguyên khi chuyển dữ liệu.
// EN: A conflicting tab keeps its source in the recovery list.
const DB_NAME = 'onluyencpp-code-drafts';
const RECOVERY = 'onluyencpp_draft_recovery_v1:';
const META = 'onluyencpp_cloud_draft_v1:';
const sourcePattern = /^cppcode_v3_(\d+):([^:]+)$/;
function address(key) {
  let m = sourcePattern.exec(key || '');
  if (m) return { task: Number(m[1]), owner: m[2], kind: 'source' };
  for (const [prefix, kind] of [[META, 'meta'], [RECOVERY, 'recovery']]) {
    if (!key?.startsWith(prefix)) continue;
    m = /^([^:]+):(\d+)$/.exec(key.slice(prefix.length));
    if (m) return { owner: m[1], task: Number(m[2]), kind };
  }
  return null;
}
const request = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
const completed = tx => new Promise((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onabort = tx.onerror = () => reject(tx.error || Error('Không ghi được bản nháp.'));
});
async function digest(value) {
  if (!globalThis.crypto?.subtle) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}
function parseCopies(value) {
  try { const data = JSON.parse(value || '[]'); return Array.isArray(data) ? data : []; } catch { return []; }
}
function mergeCopies(current, expected, next) {
  const identity = item => JSON.stringify([item?.code, item?.savedAt]);
  const before = new Set(parseCopies(expected).map(identity));
  const after = new Set(parseCopies(next).map(identity));
  const result = parseCopies(current).filter(item => !before.has(identity(item)) || after.has(identity(item)));
  const present = new Set(result.map(identity));
  for (const item of parseCopies(next)) if (!present.has(identity(item))) { result.push(item); present.add(identity(item)); }
  return JSON.stringify(result);
}

export function createDraftStorage({ legacy, indexedDB = globalThis.indexedDB, onChange = () => {}, onFault = () => {} }) {
  let db = null, opening = null, owner = null, epoch = 0, activation = 0, activating = Promise.resolve();
  let queue = Promise.resolve(), pending = 0, fallback = false;
  const retainedFaults = new Map();
  let values = new Map(), committed = new Map(), faults = new Map();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(DB_NAME) : null;
  const faultKey = a => a.owner + ':' + a.task;
  function fault(a, message) {
    faults.set(faultKey(a), message);
    if (a.owner === owner) onFault(a.task, message);
  }
  function openDb() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!indexedDB || !globalThis.crypto?.subtle) { reject(Error('IndexedDB không khả dụng.')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('drafts', { keyPath: 'key' });
        store.createIndex('owner', 'owner');
        store.createIndex('task', 'task');
      };
      req.onblocked = () => reject(Error('Kho bản nháp đang được tab khác sử dụng.'));
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        db = req.result;
        db.onversionchange = () => { db.close(); db = null; opening = null; };
        resolve(db);
      };
    });
    return opening;
  }
  function legacyEntries(user) {
    const result = [];
    try {
      for (let i = 0; i < legacy.length; i++) {
        const key = legacy.key(i), a = address(key);
        if (a?.owner === user) result.push({ key, value: legacy.getItem(key), ...a });
      }
    } catch { /* Kho cũ có thể bị trình duyệt chặn. */ }
    return result;
  }
  async function addRescue(store, a, code) {
    if (typeof code !== 'string') return null;
    const key = RECOVERY + a.owner + ':' + a.task;
    const row = await request(store.get(key));
    const copies = parseCopies(row?.value);
    if (!copies.some(item => item.code === code)) copies.push({ code, savedAt: Date.now() });
    const value = JSON.stringify(copies);
    const next = { ...row, key, ...a, kind: 'recovery', value };
    store.put(next);
    return next;
  }
  async function hydrate(user, version) {
    const entries = legacyEntries(user);
    const hashes = await Promise.all(entries.map(e => digest(e.value || '')));
    const tx = db.transaction('drafts', 'readwrite'), done = completed(tx), store = tx.objectStore('drafts');
    const rows = await request(store.index('owner').getAll(user));
    const byKey = new Map(rows.map(row => [row.key, row]));
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i], row = byKey.get(e.key), hash = hashes[i];
      if (!row) {
        const next = { ...e, legacyHash: hash };
        store.put(next); byKey.set(e.key, next);
      } else if (hash && row.legacyHash !== hash) {
        // Một tab chạy phiên bản cũ có thể đã sửa localStorage sau lần chuyển.
        if (e.kind === 'source' && e.value !== row.value) {
          const rescue = await addRescue(store, e, e.value);
          if (rescue) {
            byKey.set(rescue.key, rescue);
          }
        }
        const next = { ...row, legacyHash: hash };
        if (e.kind === 'recovery') next.value = mergeCopies(row.value, null, e.value);
        store.put(next); byKey.set(e.key, next);
      }
    }
    await done;
    if (version !== epoch) return;
    values = new Map([...byKey].filter(([, row]) => row.value !== null).map(([key, row]) => [key, row.value]));
    committed = new Map([...byKey].map(([key, row]) => [key, row.value]));
    faults = new Map();
  }
  function enqueue(key, value, a, version) {
    pending++;
    queue = queue.then(async () => {
      if (version !== epoch) throw Error('Tài khoản đã thay đổi khi đang lưu.');
      const expected = committed.get(key) ?? null;
      const tx = db.transaction('drafts', 'readwrite'), done = completed(tx), store = tx.objectStore('drafts');
      const row = await request(store.get(key)), actual = row?.value ?? null;
      let result = value, rescue = null, collision = false;
      if ((a.kind === 'source' && faults.has(faultKey(a))) || (actual !== expected && actual !== value)) {
        if (a.kind === 'source') {
          rescue = await addRescue(store, a, value);
          collision = true; result = actual;
        } else if (a.kind === 'recovery') result = mergeCopies(actual, expected, value);
        else if (value !== null && !parseMeta(value)?.dirty) result = actual;
      }
      if (!collision) {
        if (a.kind === 'meta' && result !== null && !parseMeta(result)?.dirty) {
          const source = 'cppcode_v3_' + a.task + ':' + a.owner;
          const sourceRow = await request(store.get(source));
          const desired = values.get(source) ?? null;
          if ((sourceRow?.value ?? null) !== desired) result = actual;
        }
        store.put({ ...row, key, ...a, value: result });
      }
      await done;
      if (version !== epoch) return;
      committed.set(key, result);
      if (collision) {
        if (rescue) {
          committed.set(rescue.key, rescue.value); values.set(rescue.key, rescue.value);
        }
        fault(a, 'Tab khác đã sửa bản nháp. Bản đang mở được giữ trong mục khôi phục. Hãy tải code hoặc mở lại trang.');
      } else if ((values.get(key) ?? null) === value && result !== value) {
        if (result === null) values.delete(key); else values.set(key, result);
      }
      channel?.postMessage({ key, owner: a.owner });
    }).catch(error => {
      if (version === epoch) fault(a, error?.name === 'QuotaExceededError'
        ? 'Bộ nhớ thiết bị đã đầy. Hãy tải code đang mở.' : 'Chưa lưu được bản nháp trên máy. Hãy tải code đang mở.');
    }).finally(() => { pending--; });
  }
  function parseMeta(value) { try { return JSON.parse(value); } catch { return null; } }
  async function receive(key, user) {
    if (user !== owner || fallback || pending || !db) return;
    const version = epoch;
    try {
      const tx = db.transaction('drafts', 'readonly'), done = completed(tx);
      const row = await request(tx.objectStore('drafts').get(key)); await done;
      if (version !== epoch || pending) return;
      const value = row?.value ?? null;
      committed.set(key, value);
      if ((values.get(key) ?? null) === value) return;
      if (value === null) values.delete(key); else values.set(key, value);
      onChange(key);
    } catch { /* Lần mở tiếp theo sẽ đọc lại kho. */ }
  }
  if (channel) channel.onmessage = event => { void receive(event.data?.key, event.data?.owner); };
  return {
    get isIndexedDB() { return !fallback && Boolean(db); },
    get pending() { return pending > 0; },
    get hasUnsaved() { return pending > 0 || faults.size > 0 || retainedFaults.size > 0; },
    usage() {
      let size = 0;
      if (fallback) {
        for (const entry of legacyEntries(owner)) size += new TextEncoder().encode(entry.value || '').length;
      } else {
        for (const value of values.values()) size += new TextEncoder().encode(value).length;
      }
      return size;
    },
    isBlocked(user, task) { return faults.has(user + ':' + task); },
    activate(user) {
      user = user || 'guest';
      const activationId = ++activation;
      activating = activating.then(async () => {
        await queue;
        if (activationId !== activation || (owner === user && (db || fallback))) return;
        if (faults.size) retainedFaults.set(owner, { values, committed, faults });
        const version = ++epoch;
        owner = user; values = new Map(); committed = new Map(); faults = new Map();
        const retained = retainedFaults.get(user);
        if (retained) {
          values = retained.values; committed = retained.committed; faults = retained.faults;
          retainedFaults.delete(user); return;
        }
        try {
          await openDb();
          await hydrate(user, version);
        } catch {
          fallback = true;
          onFault(null, 'IndexedDB không khả dụng. Đang dùng bộ nhớ trình duyệt có giới hạn.');
        }
      });
      return activating;
    },
    get length() { return fallback ? legacy.length : values.size; },
    key(i) { return fallback ? legacy.key(i) : [...values.keys()][i] ?? null; },
    getItem(key) { return fallback ? legacy.getItem(key) : values.get(key) ?? null; },
    setItem(key, value) {
      value = String(value);
      if (fallback) { legacy.setItem(key, value); return; }
      const a = address(key);
      if (!a || a.owner !== owner) throw Error('Bản nháp không thuộc tài khoản đang mở.');
      if (faults.has(faultKey(a)) && a.kind !== 'recovery') throw Error(faults.get(faultKey(a)));
      if ((values.get(key) ?? null) === value) return;
      values.set(key, value); enqueue(key, value, a, epoch);
    },
    removeItem(key) {
      if (fallback) { legacy.removeItem(key); return; }
      const a = address(key);
      if (!a || a.owner !== owner) throw Error('Bản nháp không thuộc tài khoản đang mở.');
      values.delete(key); enqueue(key, null, a, epoch);
    },
    async flush(user, task) {
      await queue;
      return !faults.has(user + ':' + task);
    },
    async legacyChanged(key) {
      const a = address(key);
      if (!a || a.owner !== owner || fallback || !db) return;
      await queue;
      const version = epoch, value = legacy.getItem(key), hash = await digest(value || '');
      if (a.owner !== owner || version !== epoch) return;
      const tx = db.transaction('drafts', 'readwrite'), done = completed(tx), store = tx.objectStore('drafts');
      const row = await request(store.get(key));
      let rescue;
      if (a.kind === 'source' && value !== null && value !== row?.value && hash !== row?.legacyHash)
        rescue = await addRescue(store, a, value);
      let merged = null;
      if (a.kind === 'recovery' && value !== null) {
        merged = { ...a, key, ...row, value: mergeCopies(row?.value, null, value), legacyHash: hash };
        store.put(merged);
      } else if (row) store.put({ ...row, legacyHash: hash });
      await done;
      if (version === epoch && rescue) {
        values.set(rescue.key, rescue.value); committed.set(rescue.key, rescue.value);
        onChange(rescue.key);
      }
      if (version === epoch && merged) {
        values.set(key, merged.value); committed.set(key, merged.value); onChange(key);
      }
    },
    async clearTask(task) {
      if (fallback || !db) return;
      await queue;
      const tx = db.transaction('drafts', 'readwrite'), done = completed(tx), store = tx.objectStore('drafts');
      const rows = await request(store.index('task').getAll(Number(task)));
      for (const row of rows) store.put({ ...row, value: null, legacyHash: null });
      await done;
      for (const row of rows) if (row.owner === owner) {
        values.delete(row.key); committed.set(row.key, null);
      }
    }
  };
}
