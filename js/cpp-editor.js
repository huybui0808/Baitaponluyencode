import { createCppCompletion } from './cpp-completion.js';
import { setupCodeThemePicker } from './code-theme-picker.js';
import { cppIndentGuides } from './cpp-indent-guides.js';

// VI: Editor chuyên dụng; textarea giữ vai trò cầu nối với bộ chấm hiện có.
// EN: A real editor, with the existing textarea as the grading/draft bridge.
export function createCppEditor({ textarea, host, shell,
  runCommand = () => document.getElementById('runone').click(),
  gradeCommand = () => document.getElementById('runall').click() }) {
  const status = document.getElementById('codeSaveStatus');
  const position = document.getElementById('codePosition');
  const tools = document.getElementById('codeTools');
  const quickbar = document.getElementById('codeQuickbar');
  const fontInput = document.getElementById('codeFontSize');
  const fontHint = document.getElementById('codeFontHint');
  const themeInput = document.getElementById('codeTheme');
  const modeInput = document.getElementById('codeMode');
  const wrapInput = document.getElementById('codeWrap');
  const help = document.getElementById('codeKeyboardHelp');
  const resizeHandle = document.getElementById('editorResize');
  const FONT_MIN = 12;
  const FONT_MAX = 28;
  const normalize = value => String(value).replace(/\r\n?/g, '\n');
  const sessions = new Map();
  let key = '', view, cm, wrapping, wrapConfig, modeConfig, extensions, completion;
  let syncing = false, settings = {}, hintTimer = 0, inputTimer = 0;
  try { settings = JSON.parse(localStorage.getItem('onluyencpp_editor_settings') || '{}'); } catch {}
  const clampFont = value => Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(value)));
  let fontSize = Number.isFinite(Number(settings.fontSize)) && Number(settings.fontSize) > 0
    ? clampFont(Number(settings.fontSize))
    : 16;
  wrapping = typeof settings.wrapping === 'boolean' ? settings.wrapping : matchMedia('(max-width: 600px)').matches;
  const editorThemes = new Set(Array.from(themeInput?.options || [], option => option.value));
  let editorTheme = editorThemes.has(settings.editorTheme) ? settings.editorTheme : 'dark-plus';
  let editorMode = settings.editorMode === 'dev' ? 'dev' : 'vs';
  const saveSettings = () => {
    try { localStorage.setItem('onluyencpp_editor_settings', JSON.stringify({ fontSize, wrapping, editorHeight, editorTheme, editorMode })); } catch {}
  };
  const applyTheme = () => {
    if (shell) shell.dataset.editorTheme = editorTheme;
    if (themeInput) themeInput.value = editorTheme;
  };
  const modeExtension = () => cm.autocompletion(editorMode === 'vs'
    ? { override: [completion] }
    : { override: [], activateOnTyping: false, defaultKeymap: false });
  const applyMode = () => {
    if (modeInput) modeInput.value = editorMode;
    if (help) help.textContent = (editorMode === 'vs'
      ? 'Ctrl+Space mở gợi ý · ↑/↓ chọn · Enter/Tab chèn · Esc đóng gợi ý · '
      : '') + 'Tab/Shift+Tab chỉnh lề · Ctrl+Enter chạy thử. Esc rồi Tab để rời khung code.';
    if (view && modeConfig) {
      cm.closeCompletion(view);
      view.dispatch({ effects: modeConfig.reconfigure(modeExtension()) });
    }
  };
  applyTheme();
  const syncThemePicker = setupCodeThemePicker(themeInput);
  applyMode();
  themeInput?.addEventListener('change', () => {
    editorTheme = editorThemes.has(themeInput.value) ? themeInput.value : 'dark-plus';
    applyTheme();
    saveSettings();
  });
  modeInput?.addEventListener('change', () => {
    editorMode = modeInput.value === 'dev' ? 'dev' : 'vs';
    applyMode();
    saveSettings();
  });
  const clampHeight = value => Math.min(1200, Math.max(200, Math.round(value)));
  let editorHeight = Number.isFinite(Number(settings.editorHeight)) && Number(settings.editorHeight) >= 200
    ? clampHeight(Number(settings.editorHeight)) : null;
  const setHeight = height => {
    editorHeight = clampHeight(height);
    host.style.height = `${editorHeight}px`;
    resizeHandle?.setAttribute('aria-valuenow', String(editorHeight));
    view?.requestMeasure();
  };
  if (editorHeight !== null) setHeight(editorHeight);
  if (resizeHandle) {
    resizeHandle.setAttribute('aria-valuemin', '200');
    resizeHandle.setAttribute('aria-valuemax', '1200');
    resizeHandle.setAttribute('aria-valuenow', String(editorHeight || host.getBoundingClientRect().height));
    let drag = null;
    resizeHandle.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, y: event.clientY, height: host.getBoundingClientRect().height };
      resizeHandle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    resizeHandle.addEventListener('pointermove', event => {
      if (drag?.id === event.pointerId) setHeight(drag.height + event.clientY - drag.y);
    });
    resizeHandle.addEventListener('lostpointercapture', () => {
      if (drag) { drag = null; saveSettings(); }
    });
    resizeHandle.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const height = host.getBoundingClientRect().height;
      setHeight(event.key === 'Home' ? 200 : event.key === 'End' ? 1200 : height + (event.key === 'ArrowDown' ? 32 : -32));
      saveSettings();
    });
  }
  const hideFontHint = () => {
    if (hintTimer) { window.clearTimeout(hintTimer); hintTimer = 0; }
    if (!fontHint) return;
    fontHint.hidden = true;
    fontHint.textContent = '';
  };
  const showFontHint = message => {
    if (!fontHint) return;
    if (hintTimer) window.clearTimeout(hintTimer);
    fontHint.textContent = message;
    fontHint.hidden = false;
    hintTimer = window.setTimeout(() => {
      fontHint.hidden = true;
      fontHint.textContent = '';
      hintTimer = 0;
    }, 2600);
  };
  const publish = () => {
    if (syncing) return;
    if (view) textarea.value = view.state.doc.toString();
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const setSaved = ok => {
    status.textContent = ok ? 'Đã lưu trên thiết bị' : 'Chưa lưu được — hãy tải file .cpp';
    status.classList.toggle('save-error', !ok);
  };
  const updateStatus = () => {
    if (!view) return;
    const cursor = view.state.selection.main.head;
    const line = view.state.doc.lineAt(cursor);
    position.textContent = `Dòng ${line.number}, cột ${cursor - line.from + 1}`;
  };
  const applyWrap = () => {
    if (wrapInput) wrapInput.checked = wrapping;
    if (view) view.dispatch({ effects: wrapConfig.reconfigure(wrapping ? cm.EditorView.lineWrapping : []) });
  };
  if (wrapInput) {
    wrapInput.checked = wrapping;
    wrapInput.addEventListener('change', () => {
      wrapping = wrapInput.checked;
      applyWrap();
      saveSettings();
    });
  }
  const applyFont = () => {
    host.style.setProperty('--editor-font-size', `${fontSize}px`);
    if (fontInput) fontInput.value = String(fontSize);
    view?.requestMeasure();
  };
  const restoreSettings = () => {
    let saved;
    try { saved = JSON.parse(localStorage.getItem('onluyencpp_editor_settings') || '{}'); } catch { return; }
    if (editorThemes.has(saved.editorTheme)) editorTheme = saved.editorTheme;
    if (Number.isFinite(Number(saved.fontSize)) && Number(saved.fontSize) > 0) fontSize = clampFont(Number(saved.fontSize));
    if (typeof saved.wrapping === 'boolean') wrapping = saved.wrapping;
    editorMode = saved.editorMode === 'dev' ? 'dev' : 'vs';
    applyTheme();
    syncThemePicker?.();
    applyMode();
    applyFont();
    applyWrap();
    if (Number.isFinite(Number(saved.editorHeight)) && Number(saved.editorHeight) >= 200) setHeight(Number(saved.editorHeight));
  };
  window.addEventListener('pageshow', event => { if (event.persisted) restoreSettings(); });
  window.addEventListener('storage', event => {
    if (event.key === 'onluyencpp_editor_settings') restoreSettings();
  });
  const commitFontSize = (raw, { showFeedback = true } = {}) => {
    if (inputTimer) { window.clearTimeout(inputTimer); inputTimer = 0; }
    const text = String(raw ?? '').trim();
    const parsed = Number(text);
    if (!text || !Number.isFinite(parsed)) {
      applyFont();
      hideFontHint();
      return;
    }
    const rounded = Math.round(parsed);
    if (rounded < FONT_MIN) {
      fontSize = FONT_MIN;
      applyFont();
      saveSettings();
      if (showFeedback) showFontHint(`Cỡ chữ nhỏ nhất là ${FONT_MIN} px`);
      return;
    }
    if (rounded > FONT_MAX) {
      fontSize = FONT_MAX;
      applyFont();
      saveSettings();
      if (showFeedback) showFontHint(`Cỡ chữ lớn nhất là ${FONT_MAX} px`);
      return;
    }
    fontSize = rounded;
    applyFont();
    saveSettings();
    hideFontHint();
  };
  const remember = () => {
    if (!view || !key) return;
    sessions.delete(key);
    sessions.set(key, { state: view.state, top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft });
    // Drafts stay in localStorage; cap in-memory undo histories.
    while (sessions.size > 12) sessions.delete(sessions.keys().next().value);
  };
  const setTask = (nextKey, source) => {
    const value = normalize(source);
    const next = String(nextKey);
    if (key === next && view?.state.doc.toString() === value) return;
    remember();
    key = next;
    textarea.value = value;
    if (!view) return;
    const previous = sessions.get(key);
    const state = previous?.state.doc.toString() === value
      ? previous.state.update({ effects: [
        wrapConfig.reconfigure(wrapping ? cm.EditorView.lineWrapping : []),
        modeConfig.reconfigure(modeExtension()),
      ] }).state
      : cm.EditorState.create({ doc: value, extensions });
    syncing = true;
    view.setState(state);
    view.scrollDOM.scrollTop = previous?.state.doc.toString() === value ? previous.top : 0;
    view.scrollDOM.scrollLeft = previous?.state.doc.toString() === value ? previous.left : 0;
    syncing = false;
    status.textContent = 'Bản nháp lưu trên thiết bị';
    status.classList.remove('save-error');
    updateStatus();
  };
  const replaceSource = source => {
    const value = normalize(source);
    if (view) {
      if (value === view.state.doc.toString()) return;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value },
        selection: { anchor: 0 }, scrollIntoView: true,
        annotations: [cm.Transaction.userEvent.of('input.replace'), cm.isolateHistory.of('full')] });
    } else {
      textarea.value = value;
      publish();
    }
  };
  const syncFromTextarea = () => {
    if (view && textarea.value !== view.state.doc.toString()) replaceSource(textarea.value);
  };
  const attachFontControls = () => {
    if (!fontInput) return;
    fontInput.addEventListener('input', () => {
      if (inputTimer) { window.clearTimeout(inputTimer); inputTimer = 0; }
      const text = fontInput.value.trim();
      if (!text) { hideFontHint(); return; }
      const parsed = Number(text);
      if (!Number.isFinite(parsed)) return;
      const rounded = Math.round(parsed);
      if (rounded >= FONT_MIN && rounded <= FONT_MAX) {
        fontSize = rounded;
        host.style.setProperty('--editor-font-size', `${fontSize}px`);
        view?.requestMeasure();
        saveSettings();
        hideFontHint();
        return;
      }
      // Wait briefly so typing multi-digit numbers (e.g. "2" before "20") doesn't clamp mid-keystroke.
      inputTimer = window.setTimeout(() => commitFontSize(fontInput.value, { showFeedback: true }), rounded < FONT_MIN ? 700 : 500);
    });
    fontInput.addEventListener('change', () => commitFontSize(fontInput.value, { showFeedback: true }));
    fontInput.addEventListener('blur', () => commitFontSize(fontInput.value, { showFeedback: true }));
    fontInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commitFontSize(fontInput.value, { showFeedback: true });
        fontInput.blur();
      }
    });
  };
  attachFontControls();
  const ready = import('../vendor/codemirror/codemirror-6.0.2-r5.js').then(module => {
    cm = module;
    wrapConfig = new cm.Compartment();
    modeConfig = new cm.Compartment();
    completion = createCppCompletion(cm);
    const t = cm.tags;
    const highlighting = cm.HighlightStyle.define([
      { tag: t.keyword, color: 'var(--ed-keyword)' },
      { tag: [t.typeName, t.className, t.namespace], color: 'var(--ed-type)' },
      { tag: [t.string, t.character], color: 'var(--ed-string)' },
      { tag: [t.number, t.bool, t.null], color: 'var(--ed-number)' },
      { tag: t.function(t.variableName), color: 'var(--ed-function)' },
      { tag: [t.meta, t.macroName, t.processingInstruction], color: 'var(--ed-meta)' },
      { tag: [t.operator, t.operatorKeyword], color: 'var(--ed-operator)' },
      { tag: t.comment, color: 'var(--ed-comment)' },
    ]);
    extensions = [cm.editorSetup, cm.cpp(), cm.syntaxHighlighting(highlighting), cppIndentGuides(cm),
      cm.EditorState.phrases.of({ Find: 'Tìm trong mã', Replace: 'Thay bằng', next: 'Tiếp',
        previous: 'Trước', all: 'Chọn tất cả', 'match case': 'Phân biệt hoa thường',
        regexp: 'Biểu thức chính quy', 'by word': 'Nguyên từ', replace: 'Thay',
        'replace all': 'Thay tất cả', close: 'Đóng tìm kiếm' }),
      cm.EditorState.tabSize.of(4), cm.indentUnit.of('    '),
      modeConfig.of(modeExtension()),
      cm.Prec.high(cm.keymap.of([{ key: 'Tab', run: cm.acceptCompletion }])),
      cm.Prec.highest(cm.keymap.of([
        { key: 'Mod-Enter', run: () => { runCommand(); return true; } },
        { key: 'Mod-Shift-Enter', run: () => { gradeCommand(); return true; } },
      ])),
      cm.keymap.of([cm.indentWithTab]),
      wrapConfig.of(wrapping ? cm.EditorView.lineWrapping : []),
      cm.EditorView.contentAttributes.of({ 'aria-label': 'Trình soạn thảo mã C++',
        'aria-describedby': 'codeKeyboardHelp', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false' }),
      cm.EditorView.updateListener.of(update => {
        if (update.docChanged) publish();
        if (update.docChanged || update.selectionSet) updateStatus();
        if (editorMode === 'vs' && update.docChanged &&
            update.transactions.some(tr => tr.isUserEvent('input.type'))) {
          const { head } = update.state.selection.main;
          const line = update.state.doc.lineAt(head);
          const before = line.text.slice(0, head - line.from);
          if (/(?:\.|->|::|#\s*include\s*[<"])$/.test(before)) {
            // VI: Mở gợi ý sau dấu truy cập thành viên hoặc dấu mở thư viện.
            const current = update.state;
            queueMicrotask(() => {
              if (editorMode === 'vs' && update.view.hasFocus && update.view.state === current)
                cm.startCompletion(update.view);
            });
          }
        }
      }),
    ];
    view = new cm.EditorView({ parent: host, state: cm.EditorState.create({ doc: normalize(textarea.value), extensions }) });
    textarea.hidden = true;
    host.classList.add('is-ready');
    tools.hidden = false;
    quickbar.hidden = false;
    applyFont();
    applyWrap();
    updateStatus();
    // Keep touch selection and keyboard open while tapping a coding key.
    quickbar.addEventListener('pointerdown', event => { if (event.target.closest('button')) event.preventDefault(); });
    quickbar.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || view.composing) return;
      view.focus();
      if (button.dataset.editorCommand === 'comment') {
        const { from, to } = view.state.selection.main;
        const doc = view.state.doc, first = doc.lineAt(from);
        const last = doc.lineAt(to > from && doc.lineAt(to).from === to ? to - 1 : to);
        const lines = [];
        for (let number = first.number; number <= last.number; number++) lines.push(doc.line(number));
        const contentLines = lines.filter(line => line.text.trim());
        if (!contentLines.length && lines.length === 1) contentLines.push(first);
        const uncomment = contentLines.length > 0 && contentLines.every(line => /^\s*\/\//.test(line.text));
        const changes = contentLines.map(line => {
          const indent = line.text.match(/^\s*/)[0].length;
          const at = line.from + indent;
          const remove = uncomment ? (line.text.slice(indent).startsWith('// ') ? 3 : 2) : 0;
          return { from: at, to: at + remove, insert: uncomment ? '' : '// ' };
        });
        if (changes.length) view.dispatch({ changes, userEvent: 'input' });
        return;
      }
      const commands = { indent: cm.indentMore, outdent: cm.indentLess, undo: cm.undo,
        redo: cm.redo, search: cm.openSearchPanel };
      const command = commands[button.dataset.editorCommand];
      if (command) { command(view); return; }
      const text = button.dataset.insert;
      if (!text) return;
      const pair = button.dataset.pair;
      if (pair) {
        const range = view.state.selection.main;
        if (range.empty) {
          const transaction = cm.insertBracket(view.state, text);
          if (transaction) { view.dispatch(transaction); return; }
        }
        const selected = view.state.sliceDoc(range.from, range.to);
        view.dispatch({ changes: { from: range.from, to: range.to, insert: text + selected + pair },
          selection: { anchor: range.from + text.length, head: range.from + text.length + selected.length },
          userEvent: 'input.type', scrollIntoView: true });
      } else view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.type', scrollIntoView: true });
    });
    return true;
  }).catch(error => {
    console.warn('Editor nâng cao chưa tải được; dùng ô nhập thường.', error);
    status.textContent = 'Chế độ nhập cơ bản — tải lại trang để bật editor nâng cao';
    return false;
  });
  return { ready, setTask, replaceSource, syncFromTextarea, setSaved,
    focus: () => view ? view.focus() : textarea.focus() };
}
