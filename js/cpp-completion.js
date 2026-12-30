// VI: Gợi ý cục bộ cho bài C++; không gửi mã nguồn ra ngoài.
// EN: Local C++ suggestions for practice, without a remote language service.
export function createCppCompletion(cm) {
  const snippets = [
    cm.snippetCompletion('for (int ${i} = 0; ${i} < ${n}; ++${i}) {\n\t${}\n}', { label: 'for', detail: 'vòng lặp', type: 'keyword', boost: 5 }),
    cm.snippetCompletion('if (${condition}) {\n\t${}\n}', { label: 'if', detail: 'rẽ nhánh', type: 'keyword', boost: 5 }),
    cm.snippetCompletion('while (${condition}) {\n\t${}\n}', { label: 'while', detail: 'vòng lặp', type: 'keyword', boost: 5 }),
  ];
  const keywords = 'int long double float char bool void auto const unsigned signed short static constexpr return break continue else switch case default struct class public private template typename using namespace new delete nullptr true false'.split(' ')
    .map(label => ({ label, type: 'keyword' }));
  const stdNames = {
    cout: 'ostream', cin: 'istream', cerr: 'ostream', endl: 'xuống dòng',
    string: 'chuỗi', vector: 'mảng động', array: 'mảng cố định', pair: 'cặp',
    map: 'bảng ánh xạ', set: 'tập hợp', unordered_map: 'bảng băm', unordered_set: 'tập băm',
    queue: 'hàng đợi', stack: 'ngăn xếp', priority_queue: 'hàng đợi ưu tiên',
    sort: 'sắp xếp', stable_sort: 'sắp xếp ổn định', reverse: 'đảo ngược',
    find: 'tìm kiếm', lower_bound: 'cận dưới', upper_bound: 'cận trên',
    min: 'nhỏ nhất', max: 'lớn nhất', abs: 'giá trị tuyệt đối', sqrt: 'căn bậc hai',
    accumulate: 'tính tổng', swap: 'đổi chỗ', getline: 'đọc dòng',
    stoi: 'đổi sang int', stoll: 'đổi sang long long', to_string: 'đổi sang chuỗi',
    fixed: 'định dạng số', setprecision: 'độ chính xác', setw: 'độ rộng',
    begin: 'đầu dãy', end: 'cuối dãy', size: 'kích thước',
    ios: 'luồng I/O', numeric_limits: 'giới hạn kiểu', size_t: 'kiểu kích thước',
    stringstream: 'luồng chuỗi', istringstream: 'đọc chuỗi', ostringstream: 'ghi chuỗi', bitset: 'dãy bit',
    printf: 'in định dạng', scanf: 'đọc định dạng', atoi: 'đổi sang int',
    strlen: 'độ dài chuỗi C', memset: 'gán bộ nhớ', gcd: 'ước chung lớn nhất', lcm: 'bội chung nhỏ nhất',
    pow: 'lũy thừa', floor: 'làm tròn xuống', ceil: 'làm tròn lên',
  };
  const headers = 'iostream string vector algorithm cmath iomanip numeric map set unordered_map unordered_set queue stack array utility limits cstdint cstddef iterator sstream bitset cstdio cstdlib cstring'.split(' ')
    .map(label => ({ label, type: 'text', detail: 'thư viện C++' }));
  // VI: Chỉ gợi ý tên std khi thấy thư viện tương ứng trong mã. EN: Match names to explicit includes.
  const nameHeaders = {
    iostream: 'cout cin cerr endl ios', string: 'string getline stoi stoll to_string',
    vector: 'vector', array: 'array', map: 'map', set: 'set', unordered_map: 'unordered_map',
    unordered_set: 'unordered_set', queue: 'queue priority_queue', stack: 'stack',
    utility: 'pair swap', algorithm: 'sort stable_sort reverse find lower_bound upper_bound min max',
    cmath: 'abs sqrt pow floor ceil', numeric: 'accumulate gcd lcm', iomanip: 'fixed setprecision setw',
    iterator: 'begin end size', limits: 'numeric_limits',
    cstddef: 'size_t', sstream: 'stringstream istringstream ostringstream', bitset: 'bitset',
    cstdio: 'printf scanf', cstdlib: 'atoi', cstring: 'strlen memset',
  };
  const requiredHeaders = new Map(Object.entries(nameHeaders).flatMap(([header, names]) =>
    names.split(' ').map(name => [name, header.split('|')])));
  const methods = {
    vector: 'size empty push_back pop_back front back at begin end clear resize reserve insert erase',
    string: 'size length empty push_back pop_back front back at begin end clear resize reserve insert erase substr find replace c_str',
    array: 'size empty front back at begin end fill',
    map: 'size empty begin end clear find count insert erase',
    set: 'size empty begin end clear find count insert erase',
    unordered_map: 'size empty begin end clear find count insert erase',
    unordered_set: 'size empty begin end clear find count insert erase',
    queue: 'size empty front back push pop',
    priority_queue: 'size empty top push pop',
    stack: 'size empty top push pop',
    pair: 'first second',
  };
  const withArgs = new Set('push_back at resize reserve insert erase substr find replace fill count push'.split(' '));
  const stdOptions = Object.entries(stdNames).map(([label, detail]) => ({
    label, detail: 'std · ' + detail, type: ['string', 'vector', 'array', 'pair', 'map', 'set', 'unordered_map', 'unordered_set', 'queue', 'stack', 'priority_queue'].includes(label) ? 'class' : 'function',
  }));
  const typePattern = 'long\\s+long|unsigned(?:\\s+long(?:\\s+long)?)?(?:\\s+int)?|int|long|double|float|char|bool|void|auto|string|vector|array|map|set|unordered_map|unordered_set|queue|stack|priority_queue|pair';
  const declaration = new RegExp('\\b(' + typePattern + ')(?!\\w)(?:\\s*<[^;\\n{}]*>)?\\s*[*&]?\\s*([A-Za-z_]\\w*)', 'g');
  let lastDoc, symbols;
  const readSymbols = doc => {
    if (doc === lastDoc) return symbols;
    // Mask comments and literals while preserving offsets and line breaks.
    const source = doc.toString().slice(0, 120000).replace(
      /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?/g,
      (match, offset, full) => {
        const prefix = full.slice(full.lastIndexOf('\n', offset - 1) + 1, offset);
        if (match.startsWith('"') && /^[ \t]*#[ \t]*include[ \t]*$/.test(prefix)) return match;
        return match.replace(/[^\n]/g, ' ');
      }
    );
    const found = new Map();
    declaration.lastIndex = 0;
    let match;
    while ((match = declaration.exec(source))) {
      const type = match[1], name = match[2];
      const at = match.index + match[0].lastIndexOf(name);
      if (!found.has(name)) found.set(name, { type, at, isFunction: /^\s*\(/.test(source.slice(declaration.lastIndex)) });
      // Also pick up declarations such as "int a, b, c".
      let end = declaration.lastIndex;
      for (;;) {
        const tail = /^\s*(?:\[[^\]\n]*\])?\s*,\s*[*&]?\s*([A-Za-z_]\w*)(?=\s*[,;)=\[\{])/.exec(source.slice(end));
        if (!tail) break;
        const at = end + tail[0].lastIndexOf(tail[1]);
        if (!found.has(tail[1])) found.set(tail[1], { type, at });
        end += tail[0].length;
      }
    }
    lastDoc = doc;
    const includes = new Map();
    for (const match of source.matchAll(/^[ \t]*#[ \t]*include[ \t]*(?:<([\w.+/]+)>|"([\w.+/]+)")/gm)) {
      const header = match[1] || match[2];
      if (!includes.has(header)) includes.set(header, match.index);
    }
    const usingNames = new Map();
    for (const match of source.matchAll(/\busing\s+std::(\w+)\s*;/g)) usingNames.set(match[1], match.index);
    const usingStd = /\busing\s+namespace\s+std\s*;/.exec(source)?.index ?? Infinity;
    symbols = { found, includes, usingNames, usingStd };
    return symbols;
  };
  return context => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const after = line.text.slice(pos - line.from);
    const include = /^\s*#\s*include\s*<([\w.]*)$/.exec(before);
    if (include) {
      return { from: pos - include[1].length, options: headers.map(option => ({
        ...option, apply: option.label + (after.startsWith('>') ? '' : '>'),
      })), validFor: /^[\w.]*$/ };
    }
    const token = cm.syntaxTree(state).resolveInner(pos, -1);
    for (let node = token; node; node = node.parent) {
      if (/Comment|String|CharLiteral/.test(node.name)) return null;
    }
    const { found, includes, usingNames, usingStd } = readSymbols(state.doc);
    const available = name => (requiredHeaders.get(name) || []).some(header => (includes.get(header) ?? Infinity) < pos)
      || (includes.get('bits/stdc++.h') ?? Infinity) < pos;
    const member = /\b([A-Za-z_]\w*)\s*(?:\.|->)\s*(\w*)$/.exec(before);
    if (member) {
      const type = found.get(member[1])?.type;
      if (!methods[type] || !available(type)) return null;
      return { from: pos - member[2].length, validFor: /^\w*$/,
        options: methods[type].split(' ').map(label => ({
          label, type: type === 'pair' ? 'property' : 'method', detail: type,
          apply(view, _completion, from, to) {
            const hasParen = view.state.sliceDoc(to, to + 1) === '(';
            const suffix = type === 'pair' || hasParen ? '' : '()';
            const insert = label + suffix;
            const anchor = from + insert.length - (suffix && withArgs.has(label) ? 1 : 0);
            view.dispatch({ changes: { from, to, insert }, selection: { anchor },
              userEvent: 'input.complete', scrollIntoView: true });
          },
        })) };
    }
    const qualified = /\bstd::(\w*)$/.exec(before);
    if (qualified) {
      return { from: pos - qualified[1].length, options: stdOptions.filter(option => available(option.label)), validFor: /^\w*$/ };
    }
    const word = context.matchBefore(/[A-Za-z_]\w*/);
    if (!context.explicit && (!word || !word.text)) return null;
    const locals = [...found].filter(([name, info]) => info.at < (word?.from ?? pos) && name !== word?.text)
      .map(([label, info]) => ({ label, type: info.isFunction ? 'function' : 'variable', detail: info.type, boost: 10 }));
    const standard = stdOptions.filter(option => available(option.label)).map(option =>
      usingStd < pos || (usingNames.get(option.label) ?? Infinity) < pos
        ? option : { ...option, apply: 'std::' + option.label });
    return { from: word?.from ?? pos, options: [...locals, ...snippets, ...keywords, ...standard], validFor: /^\w*$/ };
  };
}
