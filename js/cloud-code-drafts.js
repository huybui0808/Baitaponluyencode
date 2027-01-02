import { draftId, setManagedDraft } from './code-drafts.js';

const metaPrefix = 'onluyencpp_cloud_draft_v1:';
export const recoveryPrefix = 'onluyencpp_draft_recovery_v1:';
export const MAX_DRAFT_BYTES = 1048576;
const MAX_RECOVERY_BYTES = 2 * MAX_DRAFT_BYTES;
const MAX_RECOVERIES_PER_TASK = 2;
const bytes = value => new TextEncoder().encode(value).length;
async function fingerprint(code) {
  if (code === null) return 'empty';
  try {
    if (!globalThis.crypto?.subtle) return null;
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

// VI: Giữ danh tính của tab qua lần tải lại, đồng thời tránh trùng khi nhân đôi tab.
export async function claimDraftWriter() {
  const random = () => globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
  const fresh = random();
  try {
    const session = globalThis.sessionStorage, locks = globalThis.navigator?.locks;
    if (!session || !locks?.request) return fresh;
    const key = 'onluyencpp_draft_writer_v1', previous = session.getItem(key);
    const claim = id => new Promise(resolve => {
      void locks.request('onluyencpp-draft-writer:' + id, { ifAvailable: true }, lock => {
        resolve(Boolean(lock));
        if (lock) return new Promise(() => {});
      }).catch(() => resolve(false));
    });
    if (previous) for (let i = 0; i < 5; i++) {
      if (await claim(previous)) return previous;
      if (i < 4) await new Promise(resolve => setTimeout(resolve, 40));
    }
    if (await claim(fresh)) { session.setItem(key, fresh); return fresh; }
  } catch { /* Khi khóa tab không khả dụng, dùng danh tính riêng cho trang. */ }
  return fresh;
}

// VI: Chỉ ghi lên tài khoản khi bản sửa dựa trên đúng phiên bản đã đọc.
// EN: Require an explicit choice when the base or the local writer is uncertain.
export function createCloudCodeDrafts({ storage, getClient, isOnline = () => navigator.onLine, isBlocked = () => false,
  onStatus = () => {}, onRemote = () => {}, delay = 1200, timers = globalThis, automatic = true, writerId = null }) {
  let owner = null, generation = 0, index = new Set();
  const writer = writerId || globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
  const pending = new Map(), running = new Map(), bases = new Map(), edits = new Map(), conflicts = new Map(), verified = new Map();
  const liveEdits = new Set();
  const sourceKey = (user, task) => 'cppcode_' + draftId(task, user);
  const metaKey = (user, task) => metaPrefix + user + ':' + task;
  const recoveryKey = (user, task) => recoveryPrefix + user + ':' + task;
  const key = (user, task) => user + ':' + task;
  const read = name => {
    try { return JSON.parse(storage.getItem(name) || 'null'); } catch { return null; }
  };
  const writeMeta = (user, task, value) =>
    setManagedDraft(storage, metaKey(user, task), JSON.stringify({ ...value, writer, savedAt: Date.now() }));
  function recoveries(user, task) {
    const saved = read(recoveryKey(user, task));
    return Array.isArray(saved) ? saved.filter(item => typeof item?.code === 'string') : [];
  }
  function archive(user, task, code) {
    if (code === null) return;
    const copies = recoveries(user, task);
    if (copies.some(item => item.code === code)) return;
    let used = 0;
    if (!storage.isIndexedDB) for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name?.startsWith(recoveryPrefix) && name !== recoveryKey(user, task))
        used += bytes(storage.getItem(name) || '');
    }
    const value = JSON.stringify([...copies, { code, savedAt: Date.now() }]);
    if (!storage.isIndexedDB && (copies.length >= MAX_RECOVERIES_PER_TASK || used + bytes(value) > MAX_RECOVERY_BYTES))
      throw Error('Đã đầy bộ nhớ bản khôi phục. Hãy tải hoặc xóa bản cũ trước khi tiếp tục.');
    setManagedDraft(storage, recoveryKey(user, task), value);
  }
  const report = (user, task, state, detail) => { if (owner === user) onStatus(user, Number(task), state, detail); };
  const usable = user => Boolean(user && owner === user && isOnline() && getClient());
  async function rpc(name, args) {
    const client = getClient();
    if (!client) throw Error('Phiên đăng nhập không còn hoạt động.');
    const { data, error } = await client.rpc(name, args);
    if (error?.code === 'PGRST202' || error?.code === '42P01')
      throw Object.assign(Error('Đồng bộ tài khoản chưa được bật.'), { code: 'draft_unavailable' });
    if (error) throw Error(error.message || 'Không đồng bộ được bản nháp.');
    if (!data || (data.source_code !== null && typeof data.source_code !== 'string') ||
        !Number.isSafeInteger(data.revision) || data.revision < 0 ||
        !Number.isSafeInteger(data.reset_version) || data.reset_version < 0)
      throw Error('Máy chủ trả bản nháp không hợp lệ.');
    return data;
  }
  const versionOf = remote => ({ revision: remote.revision, reset: remote.reset_version });
  const sameVersion = (a, b) => a && b && a.revision === b.revision && a.reset === b.reset;
  const baseOf = (remote, hash) => ({ ...versionOf(remote), ...(hash ? { hash } : {}) });
  const sameContent = (base, remote, hash) => Boolean(base?.hash && hash && base.hash === hash && base.reset === remote.reset_version);
  const knownBase = (id, meta) => bases.get(id) || (Number.isSafeInteger(meta?.revision) && meta.revision >= 0 &&
    Number.isSafeInteger(meta?.reset) && meta.reset >= 0 ? { revision: meta.revision, reset: meta.reset, ...(meta.hash ? { hash: meta.hash } : {}) } : undefined);
  function adopt(user, task, remote, hash, forceRefresh = false, knownClean = false) {
    const id = key(user, task), name = sourceKey(user, task), local = storage.getItem(name);
    const archived = local !== null && local !== remote.source_code && !knownClean && verified.get(id) !== local;
    if (archived) archive(user, task, local);
    if (remote.source_code === null) storage.removeItem(name);
    else setManagedDraft(storage, name, remote.source_code);
    writeMeta(user, task, { ...baseOf(remote, hash), dirty: false });
    bases.set(id, baseOf(remote, hash)); verified.set(id, remote.source_code); edits.delete(id); conflicts.delete(id); liveEdits.delete(id);
    if (remote.revision > 0) index.add(Number(task)); else index.delete(Number(task));
    if (forceRefresh || local !== remote.source_code) onRemote(user, Number(task), remote.source_code);
    report(user, task, archived ? 'recovered' : remote.source_code === null ? 'empty' : 'synced');
  }
  function conflict(user, task, remote, code) {
    const id = key(user, task);
    if (!edits.has(id) && code !== null) edits.set(id, { code, mayUpload: false });
    conflicts.set(id, remote); bases.delete(id);
    report(user, task, 'conflict');
  }
  function schedule(user, task) {
    if (!automatic) return;
    const id = key(user, task);
    if (pending.has(id)) timers.clearTimeout(pending.get(id));
    pending.set(id, timers.setTimeout(() => { pending.delete(id); return sync(user, task); }, delay));
  }
  async function perform(user, task, generationAtStart, explicit = false, expectedCode = undefined) {
    const id = key(user, task);
    const active = () => owner === user && generation === generationAtStart && !isBlocked(user, Number(task));
    if (!active()) return;
    if (!usable(user)) { report(user, task, 'local'); return; }
    if (storage.flush && !(await storage.flush(user, Number(task)))) return;
    if (!active()) return;
    report(user, task, 'syncing');
    try {
      const remote = await rpc('get_my_code_draft', { p_owner: user, p_problem_id: Number(task) });
      const hash = await fingerprint(remote.source_code);
      if (!active()) return;
      if (!usable(user)) { bases.delete(id); report(user, task, 'local'); return; }
      const local = storage.getItem(sourceKey(user, task)), meta = read(metaKey(user, task));
      if (explicit && expectedCode !== undefined && local !== expectedCode) {
        report(user, task, 'manual'); return;
      }
      // VI: Khi mở lại, lấy phiên bản tài khoản mới hơn và giữ bản chưa gửi để xem lại.
      // EN: A stale draft from a previous session must not hide a newer account version.
      if (!explicit && !liveEdits.has(id) && local !== null && remote.source_code !== null &&
          local !== remote.source_code && Number.isSafeInteger(meta?.revision) &&
          meta.reset === remote.reset_version && remote.revision > meta.revision &&
          (meta.dirty === false || (meta.hash && hash && !sameContent(meta, remote, hash)))) {
        const metaBefore = storage.getItem(metaKey(user, task));
        const localHash = meta.hash ? await fingerprint(local) : null;
        if (!active() || !usable(user) || liveEdits.has(id) || storage.getItem(sourceKey(user, task)) !== local ||
            storage.getItem(metaKey(user, task)) !== metaBefore) return;
        adopt(user, task, remote, hash, false, Boolean(localHash && localHash === meta.hash));
        return;
      }
      let edit = edits.get(id);
      // VI: Phiên bản có thể tăng dù nội dung gốc vẫn giống hệt.
      if (edit && edit.code === local && !sameVersion(edit, versionOf(remote)) && sameContent(edit, remote, hash)) {
        const base = baseOf(remote, hash);
        edit = { ...edit, ...base }; edits.set(id, edit); bases.set(id, base); conflicts.delete(id);
        writeMeta(user, task, { ...base, dirty: true, manual: !automatic || Boolean(meta?.manual) });
      }
      const verifiedManualBase = edit && edit.code === local && sameVersion(edit, versionOf(remote)) &&
        (!automatic || explicit || meta?.manual);
      if (edit && (edit.code !== local || (!edit.mayUpload && !verifiedManualBase) || !sameVersion(edit, versionOf(remote)))) {
        if (edit.code === remote.source_code && local === remote.source_code) { adopt(user, task, remote, hash); return; }
        conflict(user, task, remote, edit.code); return;
      }
      if (!edit) {
        if (meta?.dirty && local !== null && local !== remote.source_code) {
          // VI: Chỉ khôi phục cơ sở đã xác minh khi phiên bản tài khoản vẫn khớp.
          if ((!automatic || explicit || meta.manual) && (sameVersion(meta, versionOf(remote)) || sameContent(meta, remote, hash))) {
            const base = baseOf(remote, hash); bases.set(id, base);
            edit = { ...base, code: local, mayUpload: true }; edits.set(id, edit);
            // VI: Cập nhật phiên bản đã xác minh, giữ danh tính tab đang sửa.
            if (!sameVersion(meta, base))
              setManagedDraft(storage, metaKey(user, task), JSON.stringify({ ...meta, ...base }));
          } else { conflict(user, task, remote, local); return; }
        } else {
          adopt(user, task, remote, hash); return;
        }
      }
      if (edit.code === remote.source_code) { adopt(user, task, remote, hash); return; }
      if (!explicit && (!automatic || meta?.manual)) { report(user, task, 'manual'); return; }
      if (bytes(edit.code) > MAX_DRAFT_BYTES) {
        report(user, task, 'error', 'Mã nguồn vượt 1 MB. Hãy tải bản trên máy trước khi thu nhỏ.'); return;
      }
      const editHash = await fingerprint(edit.code);
      if (storage.flush && !(await storage.flush(user, Number(task)))) return;
      if (!active()) return;
      if (edits.get(id) !== edit) { if (automatic) schedule(user, task); return; }
      const saved = await rpc('save_my_code_draft', { p_owner: user, p_problem_id: Number(task),
        p_source_code: edit.code, p_expected_revision: remote.revision, p_reset_version: remote.reset_version });
      if (!active()) return;
      if (saved.conflict) { conflict(user, task, saved, edits.get(id)?.code ?? edit.code); return; }
      index.add(Number(task));
      conflicts.delete(id);
      const base = baseOf(saved, editHash), latest = edits.get(id);
      bases.set(id, base);
      verified.set(id, edit.code);
      const changed = latest && latest !== edit;
      if (changed && latest.mayUpload && sameVersion(latest, edit)) edits.set(id, { ...latest, ...base });
      else if (!changed) { edits.delete(id); liveEdits.delete(id); }
      const dirty = Boolean(changed || storage.getItem(sourceKey(user, task)) !== edit.code);
      const manual = dirty && (!automatic || read(metaKey(user, task))?.manual);
      writeMeta(user, task, { ...base, dirty, manual });
      report(user, task, dirty ? manual ? 'manual' : 'pending' : 'synced');
      if (dirty && automatic && !manual) schedule(user, task);
    } catch (error) {
      if (!active()) return;
      bases.delete(id);
      if (edits.has(id)) edits.set(id, { ...edits.get(id), mayUpload: false });
      const full = error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014;
      report(user, task, error.code === 'draft_unavailable' ? 'unavailable' : 'error',
        full ? 'Bộ nhớ thiết bị đầy. Hãy tải bản đang mở trước khi tiếp tục.' : error.message);
    }
  }
  function sync(user, task, explicit = false, expectedCode = undefined) {
    const id = key(user, task);
    if (running.has(id)) return running.get(id);
    const promise = perform(user, task, generation, explicit, expectedCode).finally(() => { if (running.get(id) === promise) running.delete(id); });
    running.set(id, promise); return promise;
  }
  function localTasks(user) {
    const suffix = ':' + user, tasks = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i), match = /^cppcode_v3_(\d+):/.exec(name || '');
      if (match && name.endsWith(suffix)) tasks.push(Number(match[1]));
    }
    return tasks;
  }
  async function retry(refreshIndex = true) {
    const user = owner, version = generation;
    if (!usable(user)) return;
    if (refreshIndex) try {
      const { data, error } = await getClient().from('user_code_drafts').select('problem_id').eq('user_id', user);
      if (!error && owner === user && generation === version) index = new Set((data || []).map(row => Number(row.problem_id)));
    } catch { /* RPC có thể chưa được cài đặt. */ }
    const tasks = localTasks(user).filter(task => {
      const meta = read(metaKey(user, task));
      return automatic && (!meta || (meta.dirty && !meta.manual));
    });
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, async () => {
      while (owner === user && generation === version && next < tasks.length) await sync(user, tasks[next++]);
    }));
  }
  function invalidate() {
    generation++;
    for (const timer of pending.values()) timers.clearTimeout(timer);
    pending.clear(); running.clear(); bases.clear(); edits.clear(); conflicts.clear(); verified.clear(); liveEdits.clear();
  }
  return {
    setAutomatic(value) {
      value = Boolean(value);
      if (automatic === value) return;
      automatic = value;
      if (!value) {
        generation++;
        for (const timer of pending.values()) timers.clearTimeout(timer);
        pending.clear(); running.clear();
        // VI: Bản đang chờ không được tự gửi khi bật lại sau này.
        for (const id of edits.keys()) {
          const task = Number(id.slice(owner.length + 1));
          try { writeMeta(owner, task, { ...knownBase(id, read(metaKey(owner, task))), dirty: true, manual: true }); } catch { /* Giữ bản trên máy. */ }
        }
      }
    },
    async save(task) {
      const user = owner, version = generation;
      if (!usable(user)) { if (user) report(user, task, 'local'); return; }
      const code = storage.getItem(sourceKey(user, task));
      const existing = running.get(key(user, task));
      if (existing) await existing;
      if (owner === user && generation === version && storage.getItem(sourceKey(user, task)) === code)
        await sync(user, Number(task), true, code);
    },
    activate(user) {
      if (owner === user) return;
      invalidate(); index = new Set(); owner = user || null;
      if (owner) void retry();
    },
    disconnect() {
      generation++;
      for (const timer of pending.values()) timers.clearTimeout(timer);
      pending.clear(); running.clear();
      if (automatic) bases.clear();
      for (const [id, edit] of edits) edits.set(id, { ...edit, mayUpload: false });
    },
    open(task) { if (owner) void sync(owner, Number(task)); },
    edit(task) {
      if (!owner) return;
      const id = key(owner, task), base = knownBase(id, read(metaKey(owner, task))), code = storage.getItem(sourceKey(owner, task));
      if (code === null) return;
      liveEdits.add(id);
      const previous = edits.get(id);
      const mayUpload = !conflicts.has(id) && usable(owner) && Boolean(base) &&
        (!previous || previous.mayUpload);
      edits.set(id, { ...base, code, mayUpload });
      writeMeta(owner, task, { ...base, dirty: true, manual: !automatic });
      report(owner, task, conflicts.has(id) ? 'conflict' : !automatic ? 'manual' : usable(owner) ? 'pending' : 'local');
      if (automatic && usable(owner)) schedule(owner, Number(task));
    },
    hasCloud(task) { return index.has(Number(task)); },
    hasEdits(task) { return Boolean(owner && edits.has(key(owner, task))); },
    storeLocal(task, code) {
      if (!owner) throw Error('Chưa đăng nhập.');
      if (!storage.isIndexedDB && bytes(code) > MAX_DRAFT_BYTES)
        throw Error('Mã nguồn vượt 1 MB. Hãy tải code đang mở trước khi thu nhỏ.');
      const name = sourceKey(owner, task), meta = read(metaKey(owner, task)), local = storage.getItem(name);
      if (meta?.dirty && meta.writer && meta.writer !== writer && local !== code)
        throw Error('Bản nháp đang được sửa ở tab khác. Hãy tải bản đang mở trước khi đóng tab.');
      writeMeta(owner, task, { ...knownBase(key(owner, task), meta), dirty: true, manual: !automatic });
      setManagedDraft(storage, name, code);
    },
    conflictCode(task) { return owner ? conflicts.get(key(owner, task))?.source_code ?? null : null; },
    hasConflict(task) { return Boolean(owner && conflicts.has(key(owner, task))); },
    async resolve(task, choice) {
      const user = owner, version = generation, id = key(user, task), shown = conflicts.get(id);
      if (!usable(user) || isBlocked(user, Number(task)) || !shown || !['cloud', 'local'].includes(choice)) return false;
      const edit = edits.get(id), name = sourceKey(user, task), local = storage.getItem(name);
      const code = edit?.code ?? local;
      const remote = await rpc('get_my_code_draft', { p_owner: user, p_problem_id: Number(task) });
      const hash = await fingerprint(remote.source_code);
      if (owner !== user || version !== generation || isBlocked(user, Number(task)) ||
          edits.get(id) !== edit || storage.getItem(name) !== local) return false;
      if (!sameVersion(versionOf(shown), versionOf(remote))) { conflict(user, task, remote, code); return false; }
      if (choice === 'cloud') {
        if (code !== local) archive(user, task, code);
        adopt(user, task, remote, hash, true);
      } else {
        if (code === null) return false;
        if (remote.source_code !== code) archive(user, task, remote.source_code);
        if (local !== code) archive(user, task, local);
        setManagedDraft(storage, name, code);
        const base = baseOf(remote, hash);
        bases.set(id, base); edits.set(id, { ...base, code, mayUpload: true }); conflicts.delete(id); liveEdits.add(id);
        writeMeta(user, task, { ...base, dirty: true, manual: !automatic });
        report(user, task, automatic ? 'pending' : 'manual');
        if (automatic) schedule(user, Number(task));
        else await sync(user, Number(task), true, code);
      }
      return true;
    },
    recoveries(task) { return owner ? recoveries(owner, task) : []; },
    removeRecovery(task, position) {
      if (!owner) return;
      const copies = recoveries(owner, task);
      if (!Number.isInteger(position) || position < 0 || position >= copies.length) return;
      copies.splice(position, 1);
      if (copies.length) storage.setItem(recoveryKey(owner, task), JSON.stringify(copies));
      else storage.removeItem(recoveryKey(owner, task));
    },
    async load(task) {
      const user = owner, version = generation;
      if (!user) return null;
      await sync(user, Number(task));
      return owner === user && version === generation ? storage.getItem(sourceKey(user, task)) : null;
    },
    retry
  };
}
