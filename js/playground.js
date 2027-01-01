import { createCppEditor } from './cpp-editor.js';
import { compileCode, runCompiled } from './cpp-runtime.js';
import { consolePreview } from './console-preview.js';
import { downloadCppFile, initCppFileTransfer } from './cpp-file-transfer.js';
import { takeTransferredFiles } from './transfer-editor-handoff.js';
import { initOfflineCompilerStatus } from './offline-compiler-cache.js';

const $ = id => document.getElementById(id);
const fileMenu = $('playgroundFileMenu');
fileMenu.addEventListener('click', event => {
  if (event.target.closest('.playground-file-actions button')) fileMenu.open = false;
});
document.addEventListener('click', event => { if (!fileMenu.contains(event.target)) fileMenu.open = false; });
fileMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && fileMenu.open) { fileMenu.open = false; fileMenu.querySelector('summary').focus(); }
});
$('copyPlaygroundCode').onclick = async () => {
  const button = $('copyPlaygroundCode'), code = $('code').value;
  let copied = false;
  try { await navigator.clipboard.writeText(code); copied = true; }
  catch {
    const field = document.createElement('textarea');
    field.value = code; field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;opacity:0;left:-9999px';
    document.body.append(field); field.select();
    try { copied = document.execCommand('copy'); } catch {}
    field.remove(); button.focus();
  }
  button.textContent = copied ? 'Đã sao chép' : 'Không sao chép được';
  clearTimeout(button.copyTimer);
  button.copyTimer = setTimeout(() => { button.textContent = 'Sao chép code'; }, 2200);
};
const storageKey = 'onluyencpp_playground_v1';
const sample = '#include <iostream>\nusing namespace std;\n\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b << "\\n";\n    return 0;\n}\n';
const makeFile = (name, code = sample) => ({
  id: globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random(),
  name, code, input: code === sample ? '2 3\n' : '',
});
let files = [], activeId = '', job = null, saveTimer = 0, saveIdle = 0, runLimit = 10;
let lastStored = null, dirty = false;
const results = new Map();
const outputViews = new Map();
const motions = new WeakMap();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compactLayout = matchMedia('(max-width: 600px)');
const runActions = document.querySelector('.playground-run-actions');
function placeRunActions() {
  const slot = compactLayout.matches ? $('mobileRunSlot') : document.querySelector('.playground-filebar');
  if (runActions.parentElement !== slot) slot.append(runActions);
}
placeRunActions();
compactLayout.addEventListener('change', placeRunActions);
function feedback(element) {
  if (!element?.animate || reducedMotion.matches) return;
  motions.get(element)?.cancel();
  const motion = element.animate([
    { opacity: 0.65, transform: 'translateY(3px)' },
    { opacity: 1, transform: 'translateY(0)' },
  ], { duration: 190, easing: 'ease-out' });
  motions.set(element, motion);
}
// VI: Giữ tối đa hai bản biên dịch trong bộ nhớ khi chỉ đổi input.
// EN: Reuse a compiled module for repeated runs with different stdin.
const compiled = new Map();
async function getModule(code, signal) {
  if (signal.aborted) throw new DOMException('Đã hủy phiên chạy.', 'AbortError');
  if (compiled.has(code)) {
    const module = compiled.get(code);
    compiled.delete(code);
    compiled.set(code, module);
    return module;
  }
  const module = await compileCode(code, signal);
  if (signal.aborted) throw new DOMException('Đã hủy phiên chạy.', 'AbortError');
  compiled.set(code, module);
  if (compiled.size > 2) compiled.delete(compiled.keys().next().value);
  return module;
}
try {
  lastStored = localStorage.getItem(storageKey);
  const saved = JSON.parse(lastStored || 'null');
  if (Array.isArray(saved?.files)) {
    files = saved.files.filter(f => f && typeof f.id === 'string' && typeof f.name === 'string' &&
      typeof f.code === 'string' && typeof f.input === 'string');
    activeId = saved.activeId;
    if ([1, 5, 10, 30].includes(saved.runLimit)) runLimit = saved.runLimit;
  }
} catch {}
if (!files.length) files = [makeFile('main.cpp')];
if (!files.some(f => f.id === activeId)) activeId = files[0].id;
const activeFile = () => files.find(f => f.id === activeId);
const sameFile = (a, b) => Boolean(a && b && a.name === b.name && a.code === b.code && a.input === b.input);
const savedFiles = raw => {
  try {
    return (JSON.parse(raw || 'null')?.files || []).filter(f => f && typeof f.id === 'string' &&
      typeof f.name === 'string' && typeof f.code === 'string' && typeof f.input === 'string');
  } catch { return []; }
};
// VI: Khi mở nhiều thẻ, giữ cả hai bản nếu cùng một tệp được sửa ở hai nơi.
// EN: Preserve conflicting edits from separate browser tabs as separate files.
function mergeFiles(base, local, remote) {
  const before = new Map(base.map(f => [f.id, f]));
  const theirs = new Map(remote.map(f => [f.id, f]));
  const localIds = new Set(local.map(f => f.id));
  const merged = [];
  let conflicts = 0;
  for (const file of local) {
    const old = before.get(file.id), other = theirs.get(file.id);
    if (!other) {
      if (!old || !sameFile(file, old)) merged.push(file);
    } else if (old && sameFile(file, old)) {
      merged.push(other);
    } else {
      merged.push(file);
      if ((!old || !sameFile(other, old)) && !sameFile(file, other)) {
        const copy = makeFile(other.name.replace(/\.cpp$/i, '') + ' (bản khác).cpp', other.code);
        copy.input = other.input;
        merged.push(copy);
        conflicts++;
      }
    }
  }
  for (const file of remote) {
    if (!localIds.has(file.id) && (!before.has(file.id) || !sameFile(file, before.get(file.id)))) merged.push(file);
  }
  return { merged, conflicts };
}
function applyFiles(next) {
  files = next.length ? next : [makeFile('main.cpp')];
  if (!files.some(f => f.id === activeId)) activeId = files[0].id;
  selectFile(activeId, false);
}
function persist() {
  clearTimeout(saveTimer);
  if (saveIdle) window.cancelIdleCallback?.(saveIdle);
  saveTimer = saveIdle = 0;
  if (!dirty) return;
  try {
    const current = localStorage.getItem(storageKey);
    if (current !== lastStored) {
      const { merged, conflicts } = mergeFiles(savedFiles(lastStored), files, savedFiles(current));
      applyFiles(merged);
      if (conflicts) $('fileLoadStatus').textContent = 'Đã giữ cả hai bản sửa từ các thẻ trình duyệt.';
    }
    const value = JSON.stringify({ files, activeId, runLimit });
    localStorage.setItem(storageKey, value);
    lastStored = value;
    dirty = false;
    editor.setSaved(true);
  } catch { editor.setSaved(false); }
}
function scheduleSave() {
  dirty = true;
  clearTimeout(saveTimer);
  if (saveIdle) window.cancelIdleCallback?.(saveIdle);
  saveIdle = 0;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    if (window.requestIdleCallback) saveIdle = window.requestIdleCallback(persist, { timeout: 1000 });
    else persist();
  }, 500);
}
function renderTabs() {
  const tabs = $('fileTabs');
  const scrollLeft = tabs.scrollLeft;
  const focused = tabs.contains(document.activeElement) ? {
    id: document.activeElement.dataset.fileId, close: document.activeElement.dataset.closeTab === 'true',
  } : null;
  tabs.replaceChildren();
  for (const file of files) {
    const row = document.createElement('div');
    row.className = 'playground-tab' + (file.id === activeId ? ' is-active' : '') +
      (job?.id === file.id ? ' is-running' : '');
    const select = document.createElement('button');
    select.type = 'button';
    select.textContent = file.name;
    select.dataset.fileId = file.id;
    select.setAttribute('aria-pressed', String(file.id === activeId));
    select.addEventListener('click', () => selectFile(file.id));
    select.addEventListener('keydown', event => {
      const index = files.indexOf(file);
      const next = event.key === 'ArrowRight' ? (index + 1) % files.length :
        event.key === 'ArrowLeft' ? (index + files.length - 1) % files.length :
        event.key === 'Home' ? 0 : event.key === 'End' ? files.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      selectFile(files[next].id);
      [...tabs.querySelectorAll('[data-file-id]:not([data-close-tab])')]
        .find(button => button.dataset.fileId === activeId)?.focus({ preventScroll: true });
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.dataset.fileId = file.id;
    close.dataset.closeTab = 'true';
    close.setAttribute('aria-label', 'Đóng ' + file.name);
    close.addEventListener('click', () => closeFile(file.id));
    row.append(select, close);
    tabs.append(row);
  }
  tabs.scrollLeft = scrollLeft;
  const active = tabs.querySelector('.is-active');
  if (active) {
    const tab = active.getBoundingClientRect(), area = tabs.getBoundingClientRect();
    if (tab.left < area.left) tabs.scrollLeft -= area.left - tab.left;
    else if (tab.right > area.right) tabs.scrollLeft += tab.right - area.right;
  }
  if (focused) {
    const buttons = [...tabs.querySelectorAll('[data-file-id]')];
    const target = buttons.find(button => button.dataset.fileId === focused.id &&
      (button.dataset.closeTab === 'true') === focused.close) ||
      buttons.find(button => button.dataset.fileId === activeId && !button.dataset.closeTab);
    target?.focus({ preventScroll: true });
  }
}
function renderResult() {
  const result = results.get(activeId) || {};
  const file = activeFile();
  const stale = result.snapshot && (result.snapshot.code !== file.code || result.snapshot.input !== file.input);
  const setText = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
  setText('runstatus', (result.status || 'Chưa chạy chương trình.') + (stale ? ' Mã hoặc input đã thay đổi, hãy chạy lại.' : ''));
  $('runstatus').dataset.tone = stale ? 'muted' : (result.tone || 'muted');
  setText('runoutput', result.output || '');
  setText('consolePreview', result.preview || '');
  const showPreview = Boolean(result.preview) && outputViews.get(activeId) !== 'stdout';
  $('outputViews').hidden = !result.preview;
  $('previewHint').hidden = !showPreview;
  $('consolePreview').hidden = !showPreview;
  $('runoutput').hidden = showPreview;
  $('viewConsole').setAttribute('aria-pressed', String(showPreview));
  $('viewStdout').setAttribute('aria-pressed', String(!showPreview));
  setText('runerror', result.error || '');
  $('errorSection').hidden = !result.error;
  $('runone').disabled = $('compileOnly').disabled = Boolean(job);
  $('cancelrun').hidden = !job;
}
function selectFile(id, save = true) {
  if (!files.some(f => f.id === id)) return;
  const changed = activeId !== id;
  activeId = id;
  const file = activeFile();
  $('fileLoadStatus').textContent = '';
  editor.setTask(file.id, file.code);
  $('stdin').value = file.input;
  renderTabs();
  renderResult();
  if (changed && save) {
    feedback(document.querySelector('.playground-tab.is-active'));
    feedback(document.querySelector('.playground-filebar'));
  }
  if (save) scheduleSave();
}
function closeFile(id) {
  const file = files.find(f => f.id === id);
  if (!file || (file.code && !confirm('Đóng ' + file.name + ' và xóa bản nháp trên trình duyệt?'))) return;
  if (job?.id === id) job.controller.abort();
  const index = files.indexOf(file);
  files.splice(index, 1);
  results.delete(id);
  outputViews.delete(id);
  if (!files.length) files.push(makeFile('main.cpp'));
  if (activeId === id) selectFile(files[Math.min(index, files.length - 1)].id);
  else { renderTabs(); scheduleSave(); }
}
function cppName(raw) {
  const name = String(raw || '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100);
  return name ? (name.toLowerCase().endsWith('.cpp') ? name : name + '.cpp') : '';
}
function downloadFile() {
  downloadCppFile(activeFile());
}
async function run(compileOnly = false) {
  if (job) return;
  const file = activeFile();
  const snapshot = { code: file.code, input: file.input };
  const controller = new AbortController();
  const current = job = { id: file.id, controller };
  renderTabs();
  const update = result => {
    if (files.some(f => f.id === current.id)) results.set(current.id, { ...result, snapshot });
    renderResult();
    if (activeId === current.id) feedback($('runstatus'));
  };
  update({ status: 'Đang khởi tạo và biên dịch C++20…', tone: 'running' });
  try {
    const module = await getModule(snapshot.code, controller.signal);
    if (compileOnly) {
      update({ status: 'Biên dịch thành công.', tone: 'success' });
    } else {
      const limit = runLimit;
      update({ status: 'Đang chạy chương trình…', tone: 'running' });
      const result = await runCompiled(module, snapshot.input, controller.signal, { timeLimitMs: limit * 1000 });
      const error = [result.stderr, result.runtimeError].filter(Boolean).join('\n');
      update({
        status: result.timeLimitExceeded ? 'Vượt giới hạn thực thi ' + limit + ' giây.' :
          'Kết thúc với mã thoát ' + result.exitCode + '.',
        tone: result.timeLimitExceeded || result.exitCode !== '0' ? 'error' : 'success',
        output: result.output, error,
        preview: result.exitCode === '0' ? consolePreview(snapshot.code, snapshot.input, result.output) : null,
      });
      if (activeId === current.id) feedback($('consolePreview').hidden ? $('runoutput') : $('consolePreview'));
    }
  } catch (error) {
    update(controller.signal.aborted ? { status: 'Đã dừng.' } : {
      status: error.code === 'COMPILE_ERROR' ? 'Biên dịch thất bại.' : 'Không chạy được chương trình.',
      tone: 'error',
      error: error.message || String(error),
    });
  } finally {
    if (job === current) job = null;
    renderTabs();
    renderResult();
  }
}
const editor = createCppEditor({
  textarea: $('code'), host: $('codeEditor'), shell: document.querySelector('.editorbox'),
  runCommand: () => void run(), gradeCommand: () => void run(),
});
$('code').addEventListener('input', () => {
  editor.syncFromTextarea();
  activeFile().code = $('code').value;
  renderResult();
  scheduleSave();
});
$('stdin').addEventListener('input', () => { activeFile().input = $('stdin').value; renderResult(); scheduleSave(); });
for (const id of ['codeTheme', 'codeMode', 'codeWrap']) {
  $(id).addEventListener('change', () => feedback($('codeEditor')));
}
$('newFile').onclick = () => {
  let number = 1;
  while (files.some(file => file.name === 'untitled-' + number + '.cpp')) number++;
  const file = makeFile('untitled-' + number + '.cpp', '');
  files.push(file);
  selectFile(file.id);
  editor.focus();
};
$('renameFile').onclick = () => {
  const name = cppName(prompt('Tên tệp C++', activeFile().name));
  if (!name) return;
  activeFile().name = name;
  renderTabs();
  scheduleSave();
};
$('saveFile').onclick = downloadFile;
initCppFileTransfer($('sendCppFile'), activeFile, incoming => {
  const opened = incoming.map(file => makeFile(cppName(file.name) || 'main.cpp', file.code));
  files.push(...opened); selectFile(opened[0].id);
  $('fileLoadStatus').textContent = 'Đã mở ' + opened.length + ' tệp trong trình soạn thảo.';
  return true;
}, () => files);
$('loadCppFile').onclick = () => $('cppFileInput').click();
$('cppFileInput').onchange = async event => {
  const input = event.target, file = input.files[0];
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw Error('Tệp quá lớn, tối đa 2 MB.');
    const code = (await file.text()).replace(/^\uFEFF/, '');
    const opened = makeFile(cppName(file.name) || 'main.cpp', code);
    files.push(opened);
    selectFile(opened.id);
    $('fileLoadStatus').textContent = 'Đã mở ' + opened.name;
  } catch (error) { $('fileLoadStatus').textContent = error.message; }
  finally { input.value = ''; }
};
$('runone').onclick = () => void run();
$('compileOnly').onclick = () => void run(true);
$('cancelrun').onclick = () => job?.controller.abort();
for (const [id, mode] of [['viewConsole', 'console'], ['viewStdout', 'stdout']]) {
  $(id).onclick = () => {
    outputViews.set(activeId, mode);
    renderResult();
    feedback(mode === 'console' ? $('consolePreview') : $('runoutput'));
  };
}
$('runLimit').value = String(runLimit);
$('runLimit').onchange = () => { runLimit = Number($('runLimit').value); scheduleSave(); };
document.addEventListener('keydown', event => {
  if (event.defaultPrevented) return;
  if (event.key === 'Escape' && job && !document.querySelector('dialog[open], .cm-tooltip-autocomplete')) {
    event.preventDefault();
    job.controller.abort();
    return;
  }
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    void run();
    return;
  }
  if (event.key.toLowerCase() === 'o') {
    event.preventDefault();
    $('cppFileInput').click();
    return;
  }
  if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    downloadFile();
  }
});
window.addEventListener('pagehide', persist);
window.addEventListener('storage', event => {
  if (event.key !== storageKey || dirty) return;
  try {
    const current = localStorage.getItem(storageKey);
    if (current === lastStored) return;
    const next = savedFiles(current);
    if (!next.length) return;
    lastStored = current;
    applyFiles(next);
  } catch {}
});
const settings = document.querySelector('.playground-settings');
document.addEventListener('click', event => {
  if (!settings.contains(event.target)) settings.open = false;
});
document.addEventListener('keydown', event => {
  const openMenu = settings.open ? settings : null;
  if (event.key === 'Escape' && openMenu && !document.querySelector('dialog[open]')) {
    openMenu.open = false;
    openMenu.querySelector('summary').focus();
  }
});
selectFile(activeId, false);
const transferred = takeTransferredFiles();
if (transferred.length) {
  const opened = transferred.map(file => makeFile(cppName(file.name) || 'main.cpp', file.code));
  files.push(...opened); selectFile(opened[0].id); scheduleSave(); persist();
  $('fileLoadStatus').textContent = 'Đã mở ' + opened.length + ' tệp nhận được.';
}
initOfflineCompilerStatus();
