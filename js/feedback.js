import { feedbackId, sendFeedback } from './feedback-api.js';
import { feedbackToken } from './feedback-session.js';

const subjects = {
  problem: 'Báo cáo lỗi bài tập',
  file: 'Báo cáo lỗi file',
  test: 'Báo cáo lỗi test case',
  suggestion: 'Góp ý',
  other: 'Báo cáo lỗi',
};
const hints = {
  problem: 'Ví dụ: nội dung đề, dữ kiện hoặc ví dụ chưa rõ.',
  file: 'Ví dụ: không mở được file, gửi hoặc nhận file thất bại.',
  test: 'Ví dụ: số test, input, output hoặc kết quả bạn thấy.',
  suggestion: 'Bạn muốn cải thiện điều gì trên website?',
  other: 'Mô tả điều bạn gặp trên website.',
};
const drafts = new Map();
let initialized = false, feedback;

function pageContext() {
  if (document.body.classList.contains('playground-page')) return 'Trình soạn riêng';
  return document.getElementById('title')?.textContent.trim() || 'Trang luyện tập';
}

function createDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'cpp-transfer-dialog feedback-dialog';
  dialog.setAttribute('aria-labelledby', 'feedbackTitle');
  dialog.innerHTML = `
    <div class="feedback-head">
      <div><span class="feedback-kicker">Hỗ trợ ONLUYENC++</span><h2 id="feedbackTitle">Báo cáo lỗi và góp ý</h2></div>
      <button type="button" class="feedback-close" data-feedback-close aria-label="Đóng">×</button>
    </div>
    <p class="feedback-context" data-feedback-context></p>
    <form class="feedback-form">
      <div class="cpp-transfer-field"><label for="feedbackSubject">Tiêu đề</label>
        <input id="feedbackSubject" maxlength="120" required></div>
      <p class="feedback-greeting">Kính gửi quản trị viên ONLUYENC++,</p>
      <div class="cpp-transfer-field"><label for="feedbackMessage">Mô tả</label>
        <textarea id="feedbackMessage" rows="4" maxlength="3000" required></textarea></div>
      <div class="cpp-transfer-field"><label for="feedbackSteps">Cách tái hiện <small>Không bắt buộc</small></label>
        <textarea id="feedbackSteps" rows="2" maxlength="2000" placeholder="Các bước để gặp lại lỗi..."></textarea></div>
      <div class="cpp-transfer-field"><label for="feedbackExpected">Kết quả mong đợi <small>Không bắt buộc</small></label>
        <textarea id="feedbackExpected" rows="2" maxlength="1500" placeholder="Bạn mong website hoạt động thế nào?"></textarea></div>
      <div class="feedback-actions">
        <button type="submit" class="btn" data-feedback-send>Gửi báo cáo</button>
        <button type="button" class="btn" data-feedback-anonymous hidden>Gửi không gắn tài khoản</button>
        <button type="button" class="btn" data-feedback-copy>Sao chép báo cáo</button>
      </div>
      <textarea class="feedback-copy-area" data-feedback-copy-area readonly aria-label="Báo cáo để sao chép" hidden></textarea>
      <p class="feedback-context" data-feedback-status role="status" aria-live="polite"></p>
    </form>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const subject = find('#feedbackSubject'), message = find('#feedbackMessage');
  const steps = find('#feedbackSteps'), expected = find('#feedbackExpected');
  const status = text => { find('[data-feedback-status]').textContent = text; };
  let context = '', key = '', kind = 'other', pending = false, submitted = false, attempt = null;
  const body = () => [
    'Kính gửi quản trị viên ONLUYENC++,', '', 'Mô tả', message.value.trim(),
    ...(steps.value.trim() ? ['', 'Cách tái hiện', steps.value.trim()] : []),
    ...(expected.value.trim() ? ['', 'Kết quả mong đợi', expected.value.trim()] : []),
    '', 'Vị trí', context, '', 'Trân trọng.',
  ].join('\n');
  const save = () => drafts.set(key, {
    subject: subject.value, message: message.value, steps: steps.value, expected: expected.value, attempt,
  });
  const close = find('[data-feedback-close]'), send = find('[data-feedback-send]');
  const anonymous = find('[data-feedback-anonymous]');
  close.onclick = () => { if (!pending) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!submitted) save(); });
  find('form').addEventListener('input', () => {
    if (submitted) { submitted = false; attempt = null; send.disabled = false; send.textContent = 'Gửi báo cáo'; }
  });
  async function submit(withoutAccount = false) {
    if (pending || submitted) return;
    if (!subject.value.trim() || !message.value.trim()) { status('Nhập tiêu đề và mô tả trước khi gửi.'); return; }
    const data = { kind, subject: subject.value.trim(), message: message.value.trim(),
      steps: steps.value.trim(), expected: expected.value.trim(), context };
    const fingerprint = JSON.stringify([data, withoutAccount]);
    let readingSession = false;
    try {
      if (attempt?.fingerprint !== fingerprint) attempt = { fingerprint, id: feedbackId() };
      pending = true; close.disabled = send.disabled = anonymous.disabled = true; send.textContent = 'Đang gửi…';
      anonymous.hidden = true;
      for (const field of [subject, message, steps, expected]) field.readOnly = true;
      status('Đang gửi báo cáo qua web.');
      readingSession = !withoutAccount;
      const token = withoutAccount ? null : await feedbackToken();
      readingSession = false;
      await sendFeedback({ ...data, id: attempt.id }, location, fetch, token);
      submitted = true; drafts.delete(key); send.textContent = 'Đã gửi';
      status(withoutAccount ? 'Đã gửi báo cáo không gắn tài khoản.' : 'Đã gửi báo cáo đến quản trị viên.');
    } catch (error) {
      if (error.code === 'conflict') attempt = null;
      anonymous.hidden = withoutAccount || !(readingSession || ['auth', 'auth_unavailable'].includes(error.code));
      status(error.message || 'Chưa gửi được báo cáo.'); save();
    }
    finally {
      pending = false; close.disabled = anonymous.disabled = false; send.disabled = submitted;
      if (!submitted) send.textContent = 'Gửi báo cáo';
      for (const field of [subject, message, steps, expected]) field.readOnly = false;
    }
  }
  find('form').onsubmit = event => { event.preventDefault(); void submit(); };
  anonymous.onclick = () => { if (find('form').reportValidity()) void submit(true); };
  find('[data-feedback-copy]').onclick = async () => {
    const text = subject.value.trim() + '\n\n' + body();
    try { await navigator.clipboard.writeText(text); status('Đã sao chép báo cáo.'); }
    catch {
      const area = find('[data-feedback-copy-area]');
      area.value = text; area.hidden = false; area.focus(); area.select();
      status('Hãy sao chép phần văn bản đang chọn.');
    }
  };
  return { open(type) {
    kind = Object.hasOwn(subjects, type) ? type : 'other';
    context = pageContext().slice(0, 200); key = kind + ':' + context;
    const draft = drafts.get(key);
    attempt = draft?.attempt ?? null; submitted = false; send.disabled = false; send.textContent = 'Gửi báo cáo';
    anonymous.hidden = true;
    subject.value = draft?.subject ?? 'ONLUYENC++ - ' + subjects[kind];
    message.value = draft?.message ?? ''; steps.value = draft?.steps ?? ''; expected.value = draft?.expected ?? '';
    message.placeholder = hints[kind];
    find('[data-feedback-context]').textContent = 'Vị trí · ' + context;
    find('[data-feedback-copy-area]').hidden = true;
    status('Không cần đăng nhập. Nếu đã đăng nhập, báo cáo sẽ gắn với tài khoản. Mã nguồn không tự đính kèm.');
    dialog.showModal();
  } };
}

export function initFeedback() {
  if (initialized) return;
  initialized = true;
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-feedback]');
    if (!link) return;
    if (!feedback) feedback = createDialog();
    feedback.open(link.dataset.feedback);
  });
}

initFeedback();
