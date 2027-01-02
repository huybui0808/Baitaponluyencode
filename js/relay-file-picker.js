import { OFFLINE_MAX_FILE, OFFLINE_MAX_FILES } from './offline-relay-code.js';

export const relayFilePickerMarkup = `
  <div class="file-relay-file-picker" data-local-files hidden>
    <div class="file-relay-picker-head"><b data-picker-title>Chọn tệp</b><button type="button" class="btn" data-local-all hidden>Chọn tất cả</button></div>
    <div class="file-relay-search" data-picker-search-box><input type="search" data-picker-search autocomplete="off" aria-label="Tìm bài hoặc tệp">
      <button type="button" class="btn" data-picker-add>Thêm</button></div>
    <div class="file-relay-search-results" data-picker-results hidden></div>
    <p class="file-relay-picker-error" data-picker-error role="status" hidden></p>
    <div class="file-relay-choices" data-file-choices hidden></div>
    <div class="file-relay-file-list" data-local-file-list></div>
    <small data-local-count role="status"></small>
  </div>`;

const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();

export function createRelayFilePicker({ dialog, onChange }) {
  const find = selector => dialog.querySelector(selector);
  const search = find('[data-picker-search]'), results = find('[data-picker-results]');
  const list = find('[data-local-file-list]'), error = find('[data-picker-error]');
  const choices = find('[data-file-choices]');
  let catalog = [], selected = new Map(), taskMode = false;
  const label = file => taskMode ? 'Bài ' + file.id + (file.title ? ' · ' + file.title : '') : file.name;
  const problem = file => {
    if (file.reason) return file.reason;
    if (file.loading || file.load) return '';
    if (typeof file.code !== 'string' || !file.code.trim()) return 'Chưa có nội dung để gửi.';
    if (new TextEncoder().encode(file.code).length > OFFLINE_MAX_FILE) return 'Mã nguồn vượt giới hạn 1 MB.';
    return '';
  };
  function message(text = '') { error.textContent = text; error.hidden = !text; }
  function renderChoices() {
    choices.replaceChildren();
    for (const file of catalog) {
      const row = document.createElement('label'), check = document.createElement('input');
      check.type = 'checkbox'; check.checked = selected.has(String(file.id));
      const copy = document.createElement('span'), name = document.createElement('b'); name.textContent = file.name; copy.append(name);
      const issue = problem(file);
      if (issue) { const note = document.createElement('small'); note.textContent = issue; copy.append(note); }
      check.addEventListener('change', () => {
        if (check.checked && selected.size >= OFFLINE_MAX_FILES) {
          check.checked = false; message('Chỉ chọn tối đa 20 tệp.'); return;
        }
        if (check.checked) selected.set(String(file.id), file);
        else selected.delete(String(file.id));
        render();
      });
      row.append(check, copy); choices.append(row);
    }
  }
  function render() {
    list.replaceChildren();
    for (const file of taskMode ? selected.values() : []) {
      const row = document.createElement('div'); row.className = 'file-relay-selected';
      const copy = document.createElement('div'), title = document.createElement('b'); title.textContent = label(file); copy.append(title);
      const issue = problem(file);
      if (file.loading) {
        const note = document.createElement('small'); note.textContent = 'Đang tải bản nháp từ tài khoản…'; copy.append(note);
      }
      if (issue) {
        row.dataset.invalid = 'true';
        const note = document.createElement('small'); note.textContent = issue; copy.append(note);
      }
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn'; remove.textContent = '×';
      remove.setAttribute('aria-label', 'Bỏ ' + label(file));
      remove.onclick = () => { selected.delete(String(file.id)); render(); };
      row.append(copy, remove); list.append(row);
    }
    const files = [...selected.values()];
    const bytes = files.reduce((sum, file) => sum + (typeof file.code === 'string' ? new TextEncoder().encode(file.code).length : 0), 0);
    const issue = files.length > OFFLINE_MAX_FILES ? 'Chỉ chọn tối đa 20 tệp.' : bytes > OFFLINE_MAX_FILE ? 'Tổng mã nguồn vượt 1 MB.' : '';
    const valid = files.length > 0 && !issue && files.every(file => !file.loading && !file.load && !problem(file));
    find('[data-picker-title]').textContent = (taskMode ? 'Bài và tệp đã chọn' : 'Tệp đã chọn') + ' (' + files.length + ')';
    find('[data-local-count]').textContent = 'Đã chọn ' + files.length + ' · Tối đa 20 tệp · Tổng 1 MB';
    if (!taskMode) find('[data-local-all]').textContent = selected.size === catalog.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
    message(issue); onChange(valid, files);
  }
  async function resolveFile(file) {
    if (!file.load) return;
    const id = String(file.id), loading = { ...file, loading: true };
    selected.set(id, loading); render();
    let code = null;
    try { code = await file.load(); } catch { /* Giữ lỗi trên mục đã chọn. */ }
    if (selected.get(id) !== loading) return;
    selected.set(id, { ...file, load: null, loading: false, code,
      reason: code == null ? 'Chưa tải được bản nháp từ tài khoản.' : '' });
    render();
  }
  function add(file) {
    const id = String(file.id);
    if (selected.has(id)) return;
    if (selected.size >= OFFLINE_MAX_FILES) { message('Chỉ chọn tối đa 20 tệp.'); return; }
    selected.set(id, file); render(); void resolveFile(file);
  }
  function matches() {
    const query = normalize(search.value);
    if (!query) return [];
    return catalog.filter(file => normalize([file.id, file.title, file.name].join(' ')).includes(query)).slice(0, 10);
  }
  function showMatches() {
    results.replaceChildren(); const found = matches();
    for (const file of found) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn';
      button.textContent = label(file) + (file.load ? ' · Có bản nháp trên tài khoản' : problem(file) ? ' · ' + problem(file) : '');
      if (problem(file)) button.dataset.invalid = 'true';
      button.disabled = selected.has(String(file.id));
      button.onclick = () => { add(file); search.value = ''; results.hidden = true; search.focus(); };
      results.append(button);
    }
    results.hidden = !found.length;
  }
  function addQuery() {
    const value = search.value.trim();
    if (!value) return;
    const ids = normalize(value).replace(/\bbai\s*(?=\d)/g, '');
    if (taskMode && /^\d+(?:[\s,;]+\d+)*$/.test(ids)) {
      for (const id of ids.split(/[\s,;]+/)) {
        const file = catalog.find(item => String(item.id) === id) || { id, name: 'bai-' + id + '.cpp', reason: 'Không tìm thấy bài này.' };
        add(file);
      }
    } else {
      const found = matches();
      const exact = found.find(file => normalize(file.title) === normalize(value) || normalize(file.name) === normalize(value));
      if (exact || found.length === 1) add(exact || found[0]);
      else { showMatches(); message(found.length ? 'Chọn một kết quả bên dưới.' : 'Không tìm thấy bài hoặc tệp phù hợp.'); return; }
    }
    search.value = ''; results.hidden = true;
  }
  search.addEventListener('input', () => { message(); showMatches(); });
  search.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); addQuery(); } });
  find('[data-picker-add]').onclick = addQuery;
  find('[data-local-all]').onclick = () => {
    if (selected.size === catalog.length) selected.clear();
    else for (const file of catalog.slice(0, OFFLINE_MAX_FILES)) selected.set(String(file.id), file);
    if (!taskMode) renderChoices();
    render();
  };
  return {
    selection() { return [...selected.values()]; },
    reset(current, files) {
      catalog = files; taskMode = Boolean(current.isTask); selected = new Map();
      search.placeholder = taskMode ? 'Số hoặc tên bài, ví dụ 12, 35' : 'Tìm theo tên tệp';
      find('[data-picker-search-box]').hidden = !taskMode;
      choices.hidden = taskMode; list.hidden = !taskMode;
      find('[data-local-all]').hidden = taskMode || catalog.length < 2 || catalog.length > OFFLINE_MAX_FILES;
      search.value = ''; results.hidden = true; selected.set(String(current.id), current);
      if (!taskMode) renderChoices();
      render(); void resolveFile(current);
    },
    files() {
      const files = [...selected.values()];
      if (!files.length || files.length > OFFLINE_MAX_FILES || files.some(file => file.loading || file.load || problem(file)) ||
          files.reduce((sum, file) => sum + new TextEncoder().encode(file.code || '').length, 0) > OFFLINE_MAX_FILE) {
        throw Error('Hãy bỏ các mục báo đỏ hoặc giảm số tệp và dung lượng.');
      }
      return files;
    }
  };
}
