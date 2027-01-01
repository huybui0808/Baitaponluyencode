import { feedbackEndpoint, feedbackFailure } from './feedback-api.js';
import { feedbackToken, storedFeedbackAccount, cachedFeedbackHistory, saveFeedbackHistory } from './feedback-session.js';

const labels = { new: 'Mới', reviewing: 'Đang xem xét', resolved: 'Đã xử lý', archived: 'Lưu trữ' };
const memberLabels = { new: 'Đã gửi', reviewing: 'Đang xem xét', resolved: 'Đã xử lý', archived: 'Đã lưu trữ' };
const kinds = { problem: 'Bài tập', file: 'File', test: 'Test case', suggestion: 'Góp ý', other: 'Khác' };
let dialog, generation = 0, cursor = null, reports = [], selected = null, memberMode = false, workspaceAccount = null;
const drafts = new Map();
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const find = selector => dialog.querySelector(selector);
const date = (seconds, short = false) => new Date(seconds * 1000).toLocaleString('vi-VN',
  short ? { day: '2-digit', month: '2-digit', year: 'numeric' } : { dateStyle: 'long', timeStyle: 'short' });

async function request(method, body) {
  const mine = memberMode;
  const endpoint = feedbackEndpoint(location) + (mine ? '/mine' : '/manage');
  const token = await feedbackToken();
  if (!token) throw Error('Hãy đăng nhập để xem báo cáo.');
  let response;
  for (let attempt = 0; attempt < (method === 'POST' ? 2 : 1); attempt++) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
    try {
      response = await fetch(endpoint, { method, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body),
        signal: controller.signal });
      if (method === 'POST' && attempt === 0 && [502, 503, 504].includes(response.status)) continue;
      break;
    } catch {
      if (navigator.onLine && method === 'POST' && attempt === 0 && !controller.signal.aborted) continue;
      if (controller.signal.aborted) throw Object.assign(Error('Máy chủ phản hồi quá lâu. Vui lòng thử lại.'), { code: 'network' });
      if (!navigator.onLine) throw Object.assign(Error('Thiết bị đang ngoại tuyến. Hãy kết nối mạng rồi thử lại.'), { code: 'network' });
      throw Object.assign(Error('Không truy cập được dịch vụ báo cáo. Máy chủ có thể chưa cập nhật.'), { code: 'network' });
    } finally { clearTimeout(timer); }
  }
  if (!response.ok) {
    let code;
    try { code = (await response.json()).error; } catch { /* Phản hồi có thể không phải JSON. */ }
    if (response.status === 404 || response.status === 405) throw Error('Máy chủ chưa hỗ trợ mục báo cáo này. Vui lòng thử lại sau.');
    if (mine && response.status === 401) throw Error('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.');
    if (mine && code === 'auth_unavailable') throw Error('Chưa xác minh được tài khoản. Vui lòng thử lại.');
    throw feedbackFailure(response.status, code, !mine);
  }
  try {
    const data = await response.json();
    if (method === 'POST' && !Array.isArray(data.reports)) throw Error();
    return data;
  } catch { throw Error('Máy chủ trả về dữ liệu báo cáo không hợp lệ. Vui lòng thử lại.'); }
}

function createDialog() {
  const node = document.createElement('dialog');
  node.className = 'feedback-workspace';
  node.setAttribute('aria-labelledby', 'feedbackAdminTitle');
  node.innerHTML = `
    <header class="feedback-workspace-head">
      <div class="feedback-workspace-head-inner">
        <div class="feedback-workspace-title"><h2 id="feedbackAdminTitle">Quản lý báo cáo</h2>
          <span data-workspace-kicker>Super Admin</span></div>
        <div class="feedback-workspace-actions">
          <button type="button" class="feedback-icon-button" data-admin-refresh aria-label="Làm mới" title="Làm mới">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5.6 9a7 7 0 0 1 12-2L20 12M4 12l2.4 5a7 7 0 0 0 12-2"/></svg>
          </button>
          <button type="button" class="feedback-icon-button" data-admin-close aria-label="Đóng trang báo cáo" title="Đóng">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </div>
      </div>
    </header>
    <div class="feedback-workspace-body">
      <section class="feedback-inbox" aria-label="Danh sách báo cáo">
        <div class="feedback-inbox-heading"><div><span class="feedback-kicker">Hộp báo cáo</span><h3>Danh sách báo cáo</h3></div>
          <div class="feedback-inbox-filters" data-admin-filters>
          <select data-admin-filter aria-label="Lọc theo trạng thái"><option value="all">Tất cả</option>
            <option value="new">Mới</option><option value="reviewing">Đang xem xét</option>
            <option value="resolved">Đã xử lý</option><option value="archived">Lưu trữ</option></select>
          </div>
        </div>
        <div class="feedback-inbox-message"><p class="feedback-inbox-status" data-admin-status role="status" aria-live="polite"></p>
          <button type="button" class="feedback-retry" data-admin-retry hidden>Thử lại</button></div>
        <div class="feedback-inbox-list" data-admin-list></div>
        <button type="button" class="btn feedback-inbox-more" data-admin-more hidden>Xem thêm</button>
      </section>
      <section class="feedback-reader" aria-label="Nội dung báo cáo" data-admin-reader>
        <button type="button" class="feedback-reader-back" data-admin-back>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>Danh sách
        </button>
        <div class="feedback-reader-content" data-admin-content></div>
      </section>
    </div>`;
  document.body.append(node);
  node.querySelector('[data-admin-close]').onclick = () => node.close();
  node.querySelector('[data-admin-filter]').onchange = () => void load(false);
  node.querySelector('[data-admin-refresh]').onclick = () => void load(false);
  node.querySelector('[data-admin-retry]').onclick = () => void load(false);
  node.querySelector('[data-admin-more]').onclick = () => void load(true);
  node.querySelector('[data-admin-back]').onclick = () => {
    node.classList.remove('is-reading'); node.querySelector('.feedback-inbox-item[aria-current="true"]')?.focus();
  };
  node.addEventListener('close', () => {
    if (node.open) return;
    generation++; cursor = null; reports = []; selected = null; drafts.clear();
    node.classList.remove('is-reading');
    node.querySelector('[data-admin-list]').replaceChildren();
    node.querySelector('[data-admin-content]').replaceChildren();
    node.querySelector('[data-admin-status]').textContent = '';
  });
  return node;
}

function badge(status) {
  const node = element('span', memberMode ? (memberLabels[status] || 'Đã gửi') : (labels[status] || status), 'feedback-admin-badge');
  node.dataset.status = status; return node;
}

function renderList() {
  const list = find('[data-admin-list]');
  list.replaceChildren();
  for (const report of reports) {
    const item = element('button', null, 'feedback-inbox-item');
    item.type = 'button'; item.setAttribute('aria-current', String(selected === report.id));
    const top = element('span', null, 'feedback-inbox-meta');
    top.append(element('span', kinds[report.kind] || 'Khác'), badge(report.status));
    const bottom = element('span', null, 'feedback-inbox-bottom');
    if (!memberMode) bottom.append(element('span', report.user_email || 'Khách'));
    bottom.append(element('time', date(report.created_at, true)));
    item.append(top, element('strong', report.subject));
    if (report.message) item.append(element('span', report.message, 'feedback-inbox-preview'));
    item.onclick = () => selectReport(report.id, true);
    item.append(bottom);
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
  const heading = element('div', null, 'feedback-letter-heading');
  const top = element('div', null, 'feedback-letter-top');
  heading.append(element('span', kinds[report.kind] || 'Khác', 'feedback-kicker'));
  top.append(element('h3', report.subject), badge(report.status));
  heading.append(top);
  const meta = element('div', null, 'feedback-letter-meta');
  if (!memberMode) meta.append(element('span', 'Người gửi · ' + (report.user_email || 'Khách')));
  meta.append(element('time', (memberMode ? 'Gửi ngày · ' : '') + date(report.created_at)));
  if (!memberMode && report.mail_status) {
    const mailLabels = { sent: 'Email đã gửi', pending: 'Email đang chờ gửi', retry: 'Email gửi lỗi, sẽ thử lại',
      unconfigured: 'Chưa cấu hình gửi email' };
    meta.append(element('span', mailLabels[report.mail_status] || 'Email đang chờ gửi', 'feedback-mail-status'));
  }
  heading.append(meta); letter.append(heading);
  const body = element('div', null, 'feedback-letter-body');
  if (!report.message) {
    const text = report.detailState === 'loading' ? 'Đang tải mô tả…'
      : report.detailState === 'error' ? 'Chưa tải được mô tả.' : 'Báo cáo này không có mô tả.';
    body.append(element('p', text, 'feedback-reader-empty'));
    if (report.detailState === 'error') {
      const retry = element('button', 'Thử lại', 'feedback-retry'); retry.type = 'button';
      retry.onclick = () => selectReport(report.id); body.append(retry);
    }
  }
  for (const [label, value] of [['Mô tả', report.message],
    ['Cách tái hiện', report.steps], ['Kết quả mong đợi', report.expected]]) {
    if (!value) continue;
    const section = element('section');
    section.append(element('h4', label), element('p', value)); body.append(section);
  }
  if (!memberMode) body.append(element('p', 'Trân trọng,\n' + (report.user_email || 'Người gửi ẩn danh'), 'feedback-letter-signature'));
  content.append(letter); letter.append(body);
  if (memberMode) return;
  const form = element('form', null, 'feedback-review-form');
  const draft = drafts.get(report.id) || { status: report.status, note: report.admin_note || '' };
  let chosenStatus = draft.status;
  const choices = element('fieldset', null, 'feedback-review-choices');
  choices.append(element('legend', 'Trạng thái'));
  const choiceRow = element('div', null, 'feedback-review-choice-row');
  for (const [value, label] of Object.entries(labels)) {
    const option = element('button', label, 'feedback-review-choice'); option.type = 'button';
    option.dataset.reviewStatus = value; option.setAttribute('aria-pressed', String(value === chosenStatus));
    option.onclick = () => {
      chosenStatus = value;
      for (const button of choiceRow.children) button.setAttribute('aria-pressed', String(button === option));
      remember();
    };
    choiceRow.append(option);
  }
  choices.append(choiceRow);
  const noteLabel = element('label', 'Ghi chú quản trị');
  const note = element('textarea'); note.maxLength = 1000; note.rows = 3; note.value = draft.note;
  note.placeholder = 'Ghi chú chỉ dành cho Super Admin…'; noteLabel.append(note);
  const noteDetails = element('details', null, 'feedback-review-note');
  noteDetails.open = Boolean(draft.note); noteDetails.append(element('summary', 'Ghi chú nội bộ'), noteLabel);
  const actions = element('div', null, 'feedback-review-actions');
  const save = element('button', 'Lưu thay đổi', 'btn'); save.type = 'submit';
  const remove = element('button', 'Xóa báo cáo', 'feedback-delete-trigger'); remove.type = 'button';
  remove.dataset.reviewDelete = '';
  const status = element('p', '', 'feedback-context'); status.setAttribute('role', 'status');
  const confirm = element('div', null, 'feedback-delete-confirm'); confirm.hidden = true;
  const confirmText = element('p', 'Xóa vĩnh viễn báo cáo này khỏi web? Email đã gửi hoặc đang gửi không thể thu hồi.');
  const confirmActions = element('div', null, 'feedback-delete-actions');
  const cancelDelete = element('button', 'Hủy', 'btn'); cancelDelete.type = 'button';
  const doDelete = element('button', 'Xóa vĩnh viễn', 'feedback-delete-trigger'); doDelete.type = 'button';
  cancelDelete.dataset.reviewCancelDelete = ''; doDelete.dataset.reviewConfirmDelete = '';
  const deleteStatus = element('p', '', 'feedback-context'); deleteStatus.setAttribute('role', 'status');
  confirmActions.append(cancelDelete, doDelete); confirm.append(confirmText, confirmActions, deleteStatus);
  actions.append(save, noteDetails, remove, status); form.append(choices, actions, confirm); letter.append(form);
  remove.onclick = () => { confirm.hidden = false; deleteStatus.textContent = ''; cancelDelete.focus(); };
  cancelDelete.onclick = () => { confirm.hidden = true; remove.focus(); };
  doDelete.onclick = async () => {
    const version = generation;
    doDelete.disabled = cancelDelete.disabled = remove.disabled = save.disabled = choices.disabled = note.disabled = true;
    deleteStatus.textContent = 'Đang xóa…';
    try {
      await request('DELETE', { id: report.id });
      if (!dialog.open || memberMode) return;
      if (version !== generation) { void load(false); return; }
      reports = reports.filter(item => item.id !== report.id); drafts.delete(report.id);
      if (selected === report.id) {
        selected = null; dialog.classList.remove('is-reading'); renderList(); renderReader(null);
      } else renderList();
      find('[data-admin-status]').textContent = 'Đã xóa báo cáo.';
    } catch (error) {
      deleteStatus.textContent = error.code === 'not_found' ? 'Báo cáo không còn tồn tại. Hãy làm mới danh sách.' : error.message;
    } finally {
      doDelete.disabled = cancelDelete.disabled = remove.disabled = choices.disabled = note.disabled = false;
      save.disabled = !changed();
    }
  };
  const changed = () => chosenStatus !== report.status || note.value !== (report.admin_note || '');
  save.hidden = save.disabled = !changed();
  const remember = () => {
    if (changed()) drafts.set(report.id, { status: chosenStatus, note: note.value });
    else drafts.delete(report.id);
    save.hidden = save.disabled = !changed(); status.textContent = changed() ? 'Có thay đổi chưa lưu.' : '';
  };
  note.oninput = remember;
  form.onsubmit = async event => {
    event.preventDefault();
    if (!changed() || choices.disabled) return;
    save.disabled = remove.disabled = choices.disabled = note.disabled = true; status.textContent = 'Đang lưu…';
    const update = { id: report.id, status: chosenStatus, note: note.value };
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
    finally { remove.disabled = choices.disabled = note.disabled = false; save.hidden = save.disabled = !changed(); }
  };
}

function selectReport(id, userAction = false) {
  const report = reports.find(item => item.id === id);
  if (!report) return;
  selected = id; renderList(); renderReader(report);
  if (userAction) {
    dialog.classList.add('is-reading');
    find('[data-admin-back]').focus();
  }
  if (!report.message && !['loading', 'missing'].includes(report.detailState)) {
    report.detailState = 'loading'; renderReader(report);
    const version = generation;
    void request('POST', { id }).then(data => {
      if (version !== generation || !dialog.open) return;
      if (memberMode && data.owner_id !== workspaceAccount) throw Error();
      const detail = data.reports.find(item => item.id === id);
      if (detail?.message) {
        Object.assign(report, detail);
        if (memberMode) saveFeedbackHistory(workspaceAccount, reports, cursor);
        renderList();
      } else report.detailState = 'missing';
    }).catch(() => { report.detailState = 'error'; }).finally(() => {
      if (version === generation && dialog.open && selected === id) renderReader(report);
    });
  }
}

async function load(append) {
  const version = ++generation, status = find('[data-admin-status]'), more = find('[data-admin-more]');
  const retry = find('[data-admin-retry]'); retry.hidden = true;
  const filter = find('[data-admin-filter]').value;
  if (!append) {
    cursor = null; reports = []; selected = null; dialog.classList.remove('is-reading');
    renderList(); renderReader(null);
  }
  status.textContent = 'Đang tải báo cáo…'; more.hidden = true;
  const showCached = () => {
    const cached = memberMode && cachedFeedbackHistory();
    if (!cached || cached.accountId !== workspaceAccount) return false;
    reports = cached.reports; cursor = null; renderList();
    status.textContent = 'Đang xem bản lưu trong tab này lúc ' + new Date(cached.savedAt).toLocaleString('vi-VN') + '.';
    retry.hidden = false; more.hidden = true; return true;
  };
  if (!navigator.onLine && showCached()) return;
  try {
    const data = await request('POST', memberMode ? { cursor: cursor || '' } : { status: filter, cursor: cursor || '' });
    if (version !== generation || !dialog.open) return;
    if (memberMode && (workspaceAccount !== storedFeedbackAccount() ||
        (data.owner_id && data.owner_id !== workspaceAccount))) {
      dialog.close(); return;
    }
    reports.push(...data.reports); cursor = data.cursor; more.hidden = !cursor;
    if (memberMode && data.owner_id) saveFeedbackHistory(data.owner_id, reports, cursor);
    renderList();
    status.textContent = reports.length ? '' : memberMode ? 'Chưa có báo cáo gắn với tài khoản này.' : 'Chưa có báo cáo phù hợp.';
  } catch (error) {
    if (version === generation) {
      if ((!navigator.onLine || error.code === 'network') && showCached()) return;
      status.textContent = error.message; retry.hidden = false;
    }
  }
}

export function openFeedbackAdmin() {
  openWorkspace(false);
}

export function openFeedbackHistory() {
  openWorkspace(true);
}

function openWorkspace(isMember) {
  if (!dialog) dialog = createDialog();
  if (dialog.open) return;
  drafts.clear();
  memberMode = isMember;
  workspaceAccount = isMember ? storedFeedbackAccount() : null;
  dialog.dataset.mode = isMember ? 'member' : 'admin';
  find('#feedbackAdminTitle').textContent = isMember ? 'Báo cáo của tôi' : 'Quản lý báo cáo';
  find('[data-workspace-kicker]').textContent = isMember ? 'Thành viên' : 'Super Admin';
  find('[data-admin-filters]').hidden = isMember;
  find('[data-admin-filter]').value = 'all';
  if (!dialog.open) dialog.showModal();
  void load(false);
}

export function closeFeedbackAdmin() { if (dialog?.open) dialog.close(); }

if (typeof window !== 'undefined') window.addEventListener('storage', () => {
  if (dialog?.open && memberMode && workspaceAccount !== storedFeedbackAccount()) dialog.close();
});
