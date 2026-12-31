// VI: Đường viền trên chính khoảng trắng của mã, không tạo lớp hiển thị riêng.
// EN: Place borders on indentation text itself, without a separate visual layer.
export function cppIndentGuides({ ViewPlugin, Decoration }) {
  const unit = 4;
  const guide = Decoration.mark({ class: 'cm-indent-guide' });
  const decorate = view => {
    const { doc } = view.state;
    const ranges = [];
    let last = 0;
    for (const visible of view.visibleRanges) {
      const first = doc.lineAt(visible.from).number;
      const final = doc.lineAt(visible.to).number;
      for (let n = Math.max(first, last + 1); n <= final; n++) {
        const line = doc.line(n);
        let columns = 0, start = 0;
        for (let i = 0; i < line.text.length; i++) {
          const char = line.text[i];
          if (char !== ' ' && char !== '\t') break;
          columns += char === '\t' ? unit - columns % unit : 1;
          if (columns % unit === 0) {
            ranges.push(guide.range(line.from + start, line.from + i + 1));
            start = i + 1;
          }
        }
      }
      last = final;
    }
    return Decoration.set(ranges, true);
  };
  return ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = decorate(view); }
    update(update) {
      if (update.docChanged || update.viewportChanged) this.decorations = decorate(update.view);
    }
  }, { decorations: plugin => plugin.decorations });
}
