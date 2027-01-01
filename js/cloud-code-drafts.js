import { draftId } from './code-drafts.js';

const metaPrefix = 'onluyencpp_cloud_draft_v1:';
export const MAX_DRAFT_BYTES = 1048576;

// VI: Mỗi tài khoản có một bản nháp trên mỗi bài. Phiên bản ngăn ghi đè giữa các thiết bị.
// EN: Keep a local copy and use server revisions to detect concurrent edits.
export function createCloudCodeDrafts({ storage, getClient, isOnline = () => navigator.onLine, isBlocked = () => false,
  onStatus = () => {}, onRemote = () => {}, delay = 1200, timers = globalThis }) {
  let owner = null, index = new Set();
  const pending = new Map(), running = new Map(), conflicts = new Map();
  const sourceKey = (user, task) => 'cppcode_' + draftId(task, user);
  const metaKey = (user, task) => metaPrefix + user + ':' + task;
  const key = (user, task) => user + ':' + task;
  const readMeta = (user, task) => {
    try { return JSON.parse(storage.getItem(metaKey(user, task)) || 'null'); } catch { return null; }
  };
  // VI: Khi bộ nhớ trình duyệt đầy, chỉ bỏ bản đệm đã đồng bộ thành công.
  function storeWithEviction(name, value, protectedSource) {
    try { storage.setItem(name, value); return; }
    catch (error) { if (error.name !== 'QuotaExceededError' && error.code !== 22 && error.code !== 1014) throw error; }
    const candidates = [];
    for (let i = 0; i < storage.length; i++) {
      const source = storage.key(i), match = /^cppcode_v3_(\d+):([^:]+)$/.exec(source || '');
      if (!match || match[2] === 'guest' || source === protectedSource) continue;
      const meta = readMeta(match[2], match[1]);
      if (meta && !meta.dirty && Number(meta.revision) > 0) candidates.push({ source, time: meta.savedAt || 0 });
    }
    candidates.sort((a, b) => a.time - b.time);
    for (const item of candidates) {
      storage.removeItem(item.source);
      try { storage.setItem(name, value); return; } catch (error) {
        if (error.name !== 'QuotaExceededError' && error.code !== 22 && error.code !== 1014) throw error;
      }
    }
    storage.setItem(name, value);
  }
  const writeMeta = (user, task, value) => storeWithEviction(metaKey(user, task),
    JSON.stringify({ ...value, savedAt: Date.now() }), sourceKey(user, task));
  const report = (user, task, state, detail) => { if (owner === user) onStatus(user, Number(task), state, detail); };
  const usable = user => Boolean(user && owner === user && isOnline() && getClient());
  async function rpc(name, args) {
    const { data, error } = await getClient().rpc(name, args);
    if (error?.code === 'PGRST202' || error?.code === '42P01') {
      throw Object.assign(Error('Đồng bộ tài khoản chưa được bật. Bản nháp vẫn được giữ trên thiết bị.'), { code: 'draft_unavailable' });
    }
    if (error) throw Error(error.message || 'Không đồng bộ được bản nháp.');
    return data;
  }
  function adopt(user, task, remote) {
    const localKey = sourceKey(user, task);
    if (remote.source_code === null) storage.removeItem(localKey);
    else storeWithEviction(localKey, remote.source_code, localKey);
    writeMeta(user, task, { revision: Number(remote.revision), reset: Number(remote.reset_version), dirty: false });
    conflicts.delete(key(user, task));
    if (owner === user) onRemote(user, Number(task), remote.source_code);
  }
  function conflict(user, task, remote) {
    conflicts.set(key(user, task), remote);
    report(user, task, 'conflict', remote.source_code === null && Number(remote.reset_version) > 0 ? 'reset' : '');
  }
  function schedule(user, task) {
    const id = key(user, task);
    if (pending.has(id)) timers.clearTimeout(pending.get(id));
    pending.set(id, timers.setTimeout(() => { pending.delete(id); void sync(user, task); }, delay));
  }
  async function perform(user, task) {
    if (isBlocked(user, Number(task))) return;
    if (!usable(user)) { report(user, task, 'local'); return; }
    report(user, task, 'syncing');
    try {
      const remote = await rpc('get_my_code_draft', { p_owner: user, p_problem_id: Number(task) });
      if (owner !== user || isBlocked(user, Number(task))) return;
      const local = storage.getItem(sourceKey(user, task)), meta = readMeta(user, task);
      const revision = Number(remote.revision), reset = Number(remote.reset_version);
      if (meta && meta.reset != null && Number(meta.reset) < reset) {
        adopt(user, task, remote); report(user, task, 'reset'); return;
      }
      if (local === null || local === remote.source_code) {
        if (local !== remote.source_code) adopt(user, task, remote);
        else writeMeta(user, task, { revision, reset, dirty: false });
        conflicts.delete(key(user, task)); report(user, task, 'synced'); return;
      }
      // Bản cũ chưa có mốc phiên bản không được tự khôi phục sau khi quản trị đặt lại bài.
      if (reset > 0 && (!meta || meta.reset == null)) { conflict(user, task, remote); return; }
      if (revision > 0 && (!meta || (meta.dirty && Number(meta.revision) !== revision))) {
        conflict(user, task, remote); return;
      }
      if (meta && !meta.dirty && Number(meta.revision) !== revision) {
        adopt(user, task, remote); report(user, task, 'synced'); return;
      }
      if (new TextEncoder().encode(local).length > MAX_DRAFT_BYTES) {
        report(user, task, 'error', 'Mã nguồn vượt 1 MB. Bản trên thiết bị vẫn được giữ.'); return;
      }
      const saved = await rpc('save_my_code_draft', { p_owner: user, p_problem_id: Number(task),
        p_source_code: local, p_expected_revision: revision, p_reset_version: reset });
      if (owner !== user) return;
      if (saved.conflict) { conflict(user, task, saved); return; }
      index.add(Number(task));
      const changed = storage.getItem(sourceKey(user, task)) !== local;
      writeMeta(user, task, { revision: Number(saved.revision), reset: Number(saved.reset_version), dirty: changed });
      conflicts.delete(key(user, task));
      report(user, task, changed ? 'pending' : 'synced');
      if (changed) schedule(user, task);
    } catch (error) { report(user, task, error.code === 'draft_unavailable' ? 'unavailable' : 'error', error.message); }
  }
  function sync(user, task) {
    const id = key(user, task);
    if (running.has(id)) return running.get(id);
    const promise = perform(user, task).finally(() => running.delete(id));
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
    const user = owner;
    if (!usable(user)) return;
    if (refreshIndex) try {
      const { data, error } = await getClient().from('user_code_drafts').select('problem_id').eq('user_id', user);
      if (!error && owner === user) index = new Set((data || []).map(row => Number(row.problem_id)));
    } catch { /* RPC có thể chưa được cài đặt. */ }
    const tasks = localTasks(user).filter(task => {
      const meta = readMeta(user, task); return !conflicts.has(key(user, task)) && (!meta || meta.dirty);
    });
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, tasks.length) }, async () => {
      while (owner === user && next < tasks.length) await sync(user, tasks[next++]);
    }));
  }
  return {
    activate(user) {
      if (owner === user) return;
      for (const timer of pending.values()) timers.clearTimeout(timer);
      pending.clear(); conflicts.clear(); index = new Set(); owner = user || null;
      if (owner) void retry();
    },
    open(task) { if (owner) void sync(owner, Number(task)); },
    edit(task) {
      if (!owner) return;
      const meta = readMeta(owner, task) || { revision: 0, reset: null };
      writeMeta(owner, task, { ...meta, dirty: true });
      report(owner, task, 'pending'); schedule(owner, Number(task));
    },
    hasCloud(task) { return index.has(Number(task)); },
    storeLocal(task, code) {
      if (!owner) throw Error('Chưa đăng nhập.');
      const name = sourceKey(owner, task); storeWithEviction(name, code, name);
    },
    conflictCode(task) { return conflicts.get(key(owner, task))?.source_code ?? ''; },
    async load(task) {
      const user = owner;
      if (!user) return null;
      await sync(user, Number(task));
      return owner === user ? storage.getItem(sourceKey(user, task)) : null;
    },
    retry,
    resolve(task, choice) {
      if (!owner) return;
      const remote = conflicts.get(key(owner, task));
      if (!remote) return;
      if (choice === 'cloud') { adopt(owner, task, remote); report(owner, task, 'synced'); }
      else if (choice === 'local') {
        writeMeta(owner, task, { revision: Number(remote.revision), reset: Number(remote.reset_version), dirty: true });
        conflicts.delete(key(owner, task)); void sync(owner, Number(task));
      }
    }
  };
}
