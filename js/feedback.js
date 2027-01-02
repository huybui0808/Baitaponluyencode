import { feedbackId, sendFeedback } from './feedback-api.js';
import { feedbackToken, feedbackDrafts, saveFeedbackDrafts, storedFeedbackAccount } from './feedback-session.js';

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
    '', 'Trân trọng.',
  ].join('\n');
  const save = () => {
    if (!key || !key.startsWith((storedFeedbackAccount() || 'guest') + ':')) return;
    drafts.set(key, { subject: subject.value, message: message.value, steps: steps.value, expected: expected.value, attempt });
    saveFeedbackDrafts(drafts);
  };
  const close = find('[data-feedback-close]'), send = find('[data-feedback-send]');
  close.onclick = () => { if (!pending) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (pending) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!submitted) save(); });
  window.addEventListener('storage', () => {
    if (!dialog.open || key.startsWith((storedFeedbackAccount() || 'guest') + ':')) return;
    key = ''; drafts.clear(); subject.value = message.value = steps.value = expected.value = '';
    dialog.close();
  });
  find('form').addEventListener('input', () => {
    if (submitted) { submitted = false; attempt = null; send.disabled = !storedFeedbackAccount(); send.textContent = 'Gửi báo cáo'; }
    save();
  });
  async function submit() {
    if (pending || submitted) return;
    if (!key.startsWith((storedFeedbackAccount() || 'guest') + ':')) {
      status('Tài khoản đã thay đổi. Hãy đóng và mở lại báo cáo.'); return;
    }
    const account = storedFeedbackAccount(), submissionKey = key;
    if (!account) { status('Hãy đăng nhập để gửi báo cáo.'); return; }
    if (!subject.value.trim() || !message.value.trim()) { status('Nhập tiêu đề và mô tả trước khi gửi.'); return; }
    if (!navigator.onLine) { save(); status('Đang ngoại tuyến. Bản nháp được giữ trong tab để gửi khi có mạng.'); return; }
    const data = { kind, subject: subject.value.trim(), message: message.value.trim(),
      // Tương thích máy chủ cũ; máy chủ mới bỏ qua trường vị trí.
      steps: steps.value.trim(), expected: expected.value.trim(), context: 'ONLUYENC++' };
    const fingerprint = JSON.stringify(data);
    try {
      if (attempt?.fingerprint !== fingerprint) attempt = { fingerprint, id: feedbackId() };
      pending = true; close.disabled = send.disabled = true; send.textContent = 'Đang gửi…';
      for (const field of [subject, message, steps, expected]) field.readOnly = true;
      status('Đang gửi báo cáo qua web.');
      const token = await feedbackToken(account);
      if (!token) throw Error('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để gửi báo cáo.');
      if (storedFeedbackAccount() !== account || key !== submissionKey) {
        throw Error('Tài khoản đã thay đổi. Hãy đóng và mở lại báo cáo.');
      }
      await sendFeedback({ ...data, id: attempt.id }, location, fetch, token);
      if (storedFeedbackAccount() !== account || key !== submissionKey) return;
      submitted = true; drafts.delete(key); saveFeedbackDrafts(drafts); send.textContent = 'Đã gửi';
      status('Đã gửi báo cáo đến quản trị viên.');
    } catch (error) {
      if (storedFeedbackAccount() !== account || key !== submissionKey) return;
      if (error.code === 'conflict') attempt = null;
      status(error.message || 'Chưa gửi được báo cáo.'); save();
    }
    finally {
      pending = false; close.disabled = false; send.disabled = submitted || !storedFeedbackAccount();
      if (!submitted) send.textContent = 'Gửi báo cáo';
      for (const field of [subject, message, steps, expected]) field.readOnly = false;
    }
  }
  find('form').onsubmit = event => { event.preventDefault(); void submit(); };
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
    context = pageContext().slice(0, 200); key = (storedFeedbackAccount() || 'guest') + ':' + kind + ':' + context;
    const prefix = (storedFeedbackAccount() || 'guest') + ':';
    for (const draftKey of drafts.keys()) if (!draftKey.startsWith(prefix)) drafts.delete(draftKey);
    for (const [draftKey, draft] of feedbackDrafts()) if (!drafts.has(draftKey)) drafts.set(draftKey, draft);
    const draft = drafts.get(key);
    attempt = draft?.attempt ?? null; submitted = false; send.disabled = !storedFeedbackAccount(); send.textContent = 'Gửi báo cáo';
    subject.value = draft?.subject ?? 'ONLUYENC++ - ' + subjects[kind];
    message.value = draft?.message ?? ''; steps.value = draft?.steps ?? ''; expected.value = draft?.expected ?? '';
    message.placeholder = hints[kind];
    find('[data-feedback-copy-area]').hidden = true;
    status(!storedFeedbackAccount() ? 'Hãy đăng nhập để gửi báo cáo. Bạn vẫn có thể sao chép nội dung.'
      : draft ? 'Đã khôi phục bản nháp.' : 'Báo cáo sẽ được gửi cùng tài khoản của bạn.');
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
