import { feedbackEndpoint, feedbackFailure } from './feedback-api.js';
import { feedbackToken } from './feedback-session.js';

const labels = { new: 'Mới', reviewing: 'Đang xem xét', resolved: 'Đã xử lý', archived: 'Lưu trữ' };
const kinds = { problem: 'Bài tập', file: 'File', test: 'Test case', suggestion: 'Góp ý', other: 'Khác' };
let dialog, generation = 0, cursor = null, reports = [], selected = null;
const drafts = new Map();
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const compact = () => matchMedia('(max-width: 800px)').matches;
const find = selector => dialog.querySelector(selector);
const date = (seconds, short = false) => new Date(seconds * 1000).toLocaleString('vi-VN',
  short ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { dateStyle: 'long', timeStyle: 'short' });

async function request(method, body) {
  const token = await feedbackToken();
  if (!token) throw Error('Hãy đăng nhập bằng tài khoản Super Admin.');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(feedbackEndpoint(location) + '/manage', { method, credentials: 'omit', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body),
      signal: controller.signal });
  } catch { throw Error('Mất kết nối. Vui lòng thử lại.'); }
  finally { clearTimeout(timer); }
  if (!response.ok) {
    let code;
    try { code = (await response.json()).error; } catch { /* Phản hồi có thể không phải JSON. */ }
    throw feedbackFailure(response.status, code, true);
  }
  return response.json();
}

function createDialog() {
  const node = document.createElement('dialog');
  node.className = 'feedback-workspace';
  node.setAttribute('aria-labelledby', 'feedbackAdminTitle');
  node.innerHTML = `
    <header class="feedback-workspace-head">
      <div><span class="feedback-kicker">Quản trị · Super Admin</span><h2 id="feedbackAdminTitle">Quản lý báo cáo</h2></div>
      <div class="feedback-workspace-actions"><button type="button" class="btn" data-admin-refresh>Làm mới</button>
        <button type="button" class="feedback-close" data-admin-close aria-label="Đóng trang báo cáo">×</button></div>
    </header>
    <div class="feedback-workspace-body">
      <aside class="feedback-inbox" aria-label="Danh sách báo cáo">
        <form class="feedback-inbox-filters" data-admin-search>
          <label>Trạng thái <select data-admin-filter><option value="all">Tất cả</option>
            <option value="new">Mới</option><option value="reviewing">Đang xem xét</option>
            <option value="resolved">Đã xử lý</option><option value="archived">Lưu trữ</option></select></label>
          <label>Tài khoản <input data-admin-account maxlength="254" placeholder="Email hoặc ID"></label>
          <button type="submit" class="btn">Tìm</button>
        </form>
        <p class="feedback-inbox-status" data-admin-status role="status" aria-live="polite"></p>
        <div class="feedback-inbox-list" data-admin-list></div>
        <button type="button" class="btn feedback-inbox-more" data-admin-more hidden>Xem thêm</button>
      </aside>
      <section class="feedback-reader" aria-label="Nội dung báo cáo" data-admin-reader>
        <button type="button" class="btn feedback-reader-back" data-admin-back>← Danh sách</button>
        <div class="feedback-reader-content" data-admin-content></div>
      </section>
    </div>`;
  document.body.append(node);
  node.querySelector('[data-admin-close]').onclick = () => node.close();
  node.querySelector('[data-admin-filter]').onchange = () => void load(false);
  node.querySelector('[data-admin-search]').onsubmit = event => { event.preventDefault(); void load(false); };
  node.querySelector('[data-admin-refresh]').onclick = () => void load(false);
  node.querySelector('[data-admin-more]').onclick = () => void load(true);
  node.querySelector('[data-admin-back]').onclick = () => {
    node.classList.remove('is-reading'); node.querySelector('.feedback-inbox-item[aria-current="true"]')?.focus();
  };
  node.addEventListener('close', () => {
    generation++; cursor = null; reports = []; selected = null; drafts.clear();
    node.classList.remove('is-reading');
    node.querySelector('[data-admin-list]').replaceChildren();
    node.querySelector('[data-admin-content]').replaceChildren();
    node.querySelector('[data-admin-status]').textContent = '';
  });
  return node;
}

function badge(status) {
  const node = element('span', labels[status] || status, 'feedback-admin-badge');
  node.dataset.status = status; return node;
}

function renderList() {
  const list = find('[data-admin-list]');
  list.replaceChildren();
  for (const report of reports) {
    const item = element('button', null, 'feedback-inbox-item'); item.type = 'button';
    item.setAttribute('aria-current', String(selected === report.id));
    const top = element('span', null, 'feedback-inbox-meta');
    top.append(element('span', report.user_email || 'Khách'), element('time', date(report.created_at, true)));
    item.append(top, element('strong', report.subject), badge(report.status));
    item.onclick = () => selectReport(report.id, true);
    list.append(item);
  }
}

function renderReader(report) {
  const content = find('[data-admin-content]');
  content.replaceChildren();
  if (!report) {
    content.append(element('p', 'Chọn một báo cáo để đọc nội dung.', 'feedback-reader-empty'));
    return;
  }
  const letter = element('article', null, 'feedback-letter');
  const top = element('div', null, 'feedback-letter-top');
  top.append(element('span', kinds[report.kind] || 'Khác', 'feedback-kicker'), badge(report.status));
  letter.append(top, element('h3', report.subject));
  const meta = element('div', null, 'feedback-letter-meta');
  meta.append(element('span', 'Từ · ' + (report.user_email || 'Khách')),
    element('span', 'Đến · Quản trị viên ONLUYENC++'),
    element('time', date(report.created_at)));
  letter.append(meta);
  const body = element('div', null, 'feedback-letter-body');
  body.append(element('p', 'Kính gửi quản trị viên ONLUYENC++,'));
  for (const [label, value] of [['Mô tả', report.message], ['Vị trí', report.context],
    ['Cách tái hiện', report.steps], ['Kết quả mong đợi', report.expected]]) {
    if (!value) continue;
    const section = element('section');
    section.append(element('h4', label), element('p', value)); body.append(section);
  }
  body.append(element('p', 'Trân trọng,\n' + (report.user_email || 'Người gửi ẩn danh'), 'feedback-letter-signature'));
  letter.append(body); content.append(letter);
  const form = element('form', null, 'feedback-review-form');
  form.append(element('h4', 'Xử lý báo cáo'));
  const draft = drafts.get(report.id) || { status: report.status, note: report.admin_note || '' };
  const statusLabel = element('label', 'Trạng thái'), select = element('select');
  for (const [value, label] of Object.entries(labels)) {
    const option = element('option', label); option.value = value; select.append(option);
  }
  select.value = draft.status; statusLabel.append(select);
  const noteLabel = element('label', 'Ghi chú quản trị');
  const note = element('textarea'); note.maxLength = 1000; note.rows = 3; note.value = draft.note;
  note.placeholder = 'Ghi chú chỉ dành cho Super Admin…'; noteLabel.append(note);
  const actions = element('div', null, 'feedback-review-actions');
  const save = element('button', 'Lưu thay đổi', 'btn'); save.type = 'submit';
  const status = element('p', '', 'feedback-context'); status.setAttribute('role', 'status');
  actions.append(save, status); form.append(statusLabel, noteLabel, actions); content.append(form);
  const remember = () => { drafts.set(report.id, { status: select.value, note: note.value }); status.textContent = 'Có thay đổi chưa lưu.'; };
  select.onchange = note.oninput = remember;
  form.onsubmit = async event => {
    event.preventDefault(); save.disabled = select.disabled = note.disabled = true; status.textContent = 'Đang lưu…';
    const update = { id: report.id, status: select.value, note: note.value };
    try {
      await request('PATCH', update);
      report.status = update.status; report.admin_note = update.note;
      const draft = drafts.get(report.id);
      if (!draft || (draft.status === update.status && draft.note === update.note)) drafts.delete(report.id);
      renderList();
      if (selected === report.id) {
        const marker = find('.feedback-letter-top .feedback-admin-badge');
        if (marker) marker.replaceWith(badge(report.status));
        status.textContent = 'Đã lưu thay đổi.';
      }
    } catch (error) { status.textContent = error.message; }
    finally { save.disabled = select.disabled = note.disabled = false; }
  };
}

function selectReport(id, userAction = false) {
  const report = reports.find(item => item.id === id);
  if (!report) return;
  selected = id; renderList(); renderReader(report);
  if (userAction) {
    dialog.classList.add('is-reading');
    if (compact()) find('[data-admin-back]').focus();
  }
}

async function load(append) {
  const version = ++generation, status = find('[data-admin-status]'), more = find('[data-admin-more]');
  const filter = find('[data-admin-filter]').value, account = find('[data-admin-account]').value.trim();
  if (!append) {
    cursor = null; reports = []; selected = null; dialog.classList.remove('is-reading');
    renderList(); renderReader(null);
  }
  status.textContent = 'Đang tải báo cáo…'; more.hidden = true;
  try {
    const data = await request('POST', { status: filter, account, cursor: cursor || '' });
    if (version !== generation || !dialog.open) return;
    reports.push(...data.reports); cursor = data.cursor; more.hidden = !cursor;
    renderList();
    if (!selected && reports.length && !compact()) selectReport(reports[0].id);
    status.textContent = reports.length ? 'Danh sách báo cáo' : 'Chưa có báo cáo phù hợp.';
  } catch (error) { if (version === generation) status.textContent = error.message; }
}

export function openFeedbackAdmin() {
  if (!dialog) dialog = createDialog();
  if (!dialog.open) dialog.showModal();
  void load(false);
}

export function closeFeedbackAdmin() { if (dialog?.open) dialog.close(); }
