// VI: Bộ chọn dùng cùng danh sách và bảng màu với trình soạn.
// EN: The picker shares the editor's options and palette definitions.
export function setupCodeThemePicker(select) {
  const trigger = document.getElementById('codeThemeTrigger');
  const dialog = document.getElementById('codeThemeDialog');
  if (!select || !trigger || !dialog?.showModal) return;
  const name = document.getElementById('codeThemeName');
  const search = dialog.querySelector('.code-theme-search');
  const grid = dialog.querySelector('.code-theme-grid');
  const empty = dialog.querySelector('.code-theme-empty');
  const filters = [...dialog.querySelectorAll('[data-filter]')];
  const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let filter = 'all';
  let cards = [];
  const buildCards = () => {
    if (cards.length) return;
    cards = [...select.options].map(option => {
      const kind = option.parentElement.label.includes('sáng') ? 'light' : 'dark';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-theme-card';
      const preview = document.createElement('span');
      preview.className = 'code-theme-preview';
      preview.dataset.editorTheme = option.value;
      preview.setAttribute('aria-hidden', 'true');
      preview.innerHTML = '<span><b>int</b> <i>main</i>() {</span><span>  <i>cout</i> &lt;&lt; <em>"Hello"</em>;</span><span>  <b>return</b> <strong>0</strong>;</span><span>}</span>';
      const title = document.createElement('span');
      title.className = 'code-theme-card-title';
      title.textContent = option.textContent;
      button.append(preview, title);
      button.addEventListener('click', () => {
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        dialog.close();
      });
      grid.append(button);
      return { button, kind, value: option.value, text: normalize(option.textContent) };
    });
  };
  const sync = () => {
    name.textContent = select.selectedOptions[0]?.textContent || 'Dark+';
    trigger.setAttribute('aria-label', 'Chọn theme code, hiện tại ' + name.textContent);
    cards.forEach(card => card.button.setAttribute('aria-pressed', String(card.value === select.value)));
  };
  const refresh = () => {
    const query = normalize(search.value.trim());
    let visible = 0;
    cards.forEach(card => {
      const show = (filter === 'all' || filter === card.kind) && card.text.includes(query);
      card.button.hidden = !show;
      if (show) visible++;
    });
    empty.hidden = visible > 0;
    filters.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
  };
  trigger.addEventListener('click', () => {
    buildCards();
    sync();
    search.value = '';
    filter = 'all';
    refresh();
    dialog.showModal();
    grid.scrollTop = 0;
    const selected = cards.find(card => card.value === select.value)?.button;
    if (selected) {
      const card = selected.getBoundingClientRect(), area = grid.getBoundingClientRect();
      if (card.bottom > area.bottom) grid.scrollTop += card.bottom - area.bottom + 4;
    }
    if (matchMedia('(max-width: 600px)').matches) dialog.querySelector('.code-theme-close').focus({ preventScroll: true });
    else search.focus({ preventScroll: true });
  });
  search.addEventListener('input', refresh);
  filters.forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    refresh();
    grid.scrollTop = 0;
  }));
  dialog.querySelector('.code-theme-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }));
  select.addEventListener('change', sync);
  sync();
  select.hidden = true;
  trigger.hidden = false;
  if (window.requestIdleCallback) window.requestIdleCallback(buildCards, { timeout: 2000 });
  return sync;
}
