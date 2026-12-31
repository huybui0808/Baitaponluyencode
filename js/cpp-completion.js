import { standardLibrary, memberGroups, members } from './cpp-completion-data.js';

// VI: Gợi ý chạy trên thiết bị, không gửi mã nguồn ra ngoài.
// EN: Completion is local and never sends source to a service.
export function createCppCompletion(cm) {
  const split = text => text ? text.split(/\s+/) : [];
  const headers = Object.keys(standardLibrary).sort();
  const catalog = new Map();
  for (const [header, groups] of Object.entries(standardLibrary)) {
    groups.forEach((names, index) => {
      for (const name of split(names)) {
        if (!catalog.has(name)) catalog.set(name, { name, kind: ['class', 'function', 'constant'][index], headers: [] });
        catalog.get(name).headers.push(header);
      }
    });
  }
  const macroNames = new Map(split('INT_MIN INT_MAX LLONG_MIN LLONG_MAX UINT_MAX CHAR_MIN CHAR_MAX').map(n => [n, 'climits']));
  macroNames.set('assert', 'cassert');
  for (const [n, h] of [['EOF', 'cstdio'], ['EXIT_SUCCESS', 'cstdlib'], ['EXIT_FAILURE', 'cstdlib'], ['RAND_MAX', 'cstdlib']]) macroNames.set(n, h);
  const memberOptions = Object.fromEntries(Object.entries(members).map(([type, groups]) => [
    type, [...new Set(groups.flatMap(group => split(memberGroups[group] || group)))],
  ]));
  memberOptions.iostream = [...new Set([...memberOptions.istream, ...memberOptions.ostream])];
  const propertyNames = new Set(['first', 'second']);
  const noArgument = new Set(split('size size_bytes length empty begin end cbegin cend rbegin rend crbegin crend front back top data clear pop_back pop_front pop get release reset c_str capacity max_size shrink_to_fit good fail bad eof tellg tellp gcount sync peek unget flush str view is_open close count_all any all none to_string to_ulong to_ullong has_value value index valueless_by_exception use_count unique'));
  const manipulators = new Set(split('endl ends flush fixed scientific defaultfloat hexfloat boolalpha noboolalpha hex dec oct left right internal showpoint noshowpoint showpos noshowpos uppercase nouppercase'));
  const keywords = split('alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t char16_t char32_t class const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype default delete do double dynamic_cast else enum explicit export extern false float friend goto if inline int long mutable namespace new noexcept not not_eq nullptr operator or or_eq private protected public register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor xor_eq concept for').map(label => ({ label, type: 'keyword' }));
  const snippets = [
    cm.snippetCompletion('for (int ${i} = 0; ${i} < ${n}; ++${i}) {\n\t${}\n}', { label: 'for', detail: 'vòng lặp', type: 'keyword', boost: 5 }),
    cm.snippetCompletion('if (${condition}) {\n\t${}\n}', { label: 'if', detail: 'rẽ nhánh', type: 'keyword', boost: 5 }),
    cm.snippetCompletion('while (${condition}) {\n\t${}\n}', { label: 'while', detail: 'vòng lặp', type: 'keyword', boost: 5 }),
  ];
  const scoped = {
    ranges: { header: 'algorithm', names: split('subrange sort stable_sort find find_if count count_if reverse min max min_element max_element all_of any_of none_of binary_search lower_bound upper_bound equal merge copy copy_if transform unique remove remove_if'), types: ['subrange'] },
    views: { header: 'ranges', names: split('all filter transform take take_while drop drop_while reverse iota single empty join split elements keys values') },
    chrono: { header: 'chrono', names: split('duration time_point system_clock steady_clock high_resolution_clock milliseconds microseconds nanoseconds seconds minutes hours duration_cast time_point_cast'), types: split('duration time_point system_clock steady_clock high_resolution_clock milliseconds microseconds nanoseconds seconds minutes hours') },
    numbers: { header: 'numbers', names: split('pi pi_v e e_v sqrt2 sqrt2_v') },
    filesystem: { header: 'filesystem', names: split('path directory_entry directory_iterator recursive_directory_iterator file_status exists is_directory is_regular_file file_size create_directory create_directories remove remove_all current_path absolute'), types: split('path directory_entry directory_iterator recursive_directory_iterator file_status') },
  };
  const typeNames = [...new Set([...Object.keys(members), ...split('multimap unordered_multimap unordered_multiset')])];
  // VI: Ưu tiên tên dài để đọc đúng kiểu lồng và tên có dấu gạch dưới.
  const aliasesToMembers = { wstring: 'string', u16string: 'string', u32string: 'string', basic_string: 'string',
    wstring_view: 'string_view', basic_string_view: 'string_view', wstringstream: 'stringstream', wiostream: 'iostream',
    wistream: 'istream', wostream: 'ostream' };
  const escapedTypes = [...new Set([...typeNames, ...Object.keys(aliasesToMembers),
    ...split('int long double float char bool void auto short unsigned size_t ptrdiff_t int32_t int64_t uint32_t uint64_t')])]
    .sort((a, b) => b.length - a.length).join('|');
  const declaration = new RegExp('\\b(?:std::)?(' + escapedTypes + ')(?!\\w)(?:\\s*<(?:[^<>;\\n{}]|<[^<>;\\n{}]*>)*>)?\\s*[*&]*\\s*([A-Za-z_]\\w*)', 'g');
  function templateElement(text, type) {
    const start = text.indexOf('<'), end = text.lastIndexOf('>');
    if (start < 0 || end < start) return null;
    const args = [];
    let depth = 0, begin = start + 1;
    for (let i = begin; i <= end; i++) {
      if (i === end || (text[i] === ',' && depth === 0)) {
        args.push(text.slice(begin, i).trim()); begin = i + 1;
      } else if (text[i] === '<') depth++;
      else if (text[i] === '>') depth--;
    }
    const index = ['map', 'multimap', 'unordered_map', 'unordered_multimap'].includes(type) ? 1 : 0;
    return /^(?:std::)?([A-Za-z_]\w*)/.exec(args[index] || '')?.[1] || null;
  }
  let lastDoc, cached;
  function readDocument(doc) {
    if (doc === lastDoc) return cached;
    const raw = doc.toString().slice(0, 120000);
    const masked = raw.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?/g,
      (match, offset, full) => {
        const prefix = full.slice(full.lastIndexOf('\n', offset - 1) + 1, offset);
        if (match.startsWith('"') && /^[ \t]*#[ \t]*include[ \t]*$/.test(prefix)) return match;
        return match.replace(/[^\n]/g, ' ');
      });
    const includes = new Map();
    for (const m of masked.matchAll(/^[ \t]*#[ \t]*include[ \t]*(?:<([\w.+/]+)>|"([\w.+/]+)")/gm)) {
      includes.set(m[1] || m[2], m.index);
    }
    const usingStd = /\busing\s+namespace\s+std\s*;/.exec(masked)?.index ?? Infinity;
    const usingNames = new Map();
    for (const m of masked.matchAll(/\busing\s+std::(\w+)\s*;/g)) usingNames.set(m[1], m.index);
    const source = masked.replace(/^[ \t]*#[^\n]*/gm, line => ' '.repeat(line.length));
    // Scope IDs let local variables shadow outer declarations.
    const scopeAt = new Int32Array(source.length + 1), parents = [-1], stack = [0], braceScopes = new Map();
    for (let i = 0; i < source.length; i++) {
      scopeAt[i] = stack.at(-1);
      if (source[i] === '{') {
        const id = parents.length; parents.push(stack.at(-1)); stack.push(id); braceScopes.set(i, id);
      } else if (source[i] === '}' && stack.length > 1) stack.pop();
    }
    scopeAt[source.length] = stack.at(-1);
    const found = new Map(), custom = new Map(), aliases = new Map();
    for (const m of source.matchAll(/\b(?:struct|class)\s+(\w+)\s*(?:[^;{}]*?)\{/g)) {
      custom.set(m[1], braceScopes.get(m.index + m[0].lastIndexOf('{')));
    }
    for (const m of source.matchAll(/\busing\s+(\w+)\s*=\s*(?:std::)?(\w+)\s*(?:<[^;\n]*>)?\s*;/g)) aliases.set(m[1], m[2]);
    const add = (name, info) => { if (!found.has(name)) found.set(name, []); found.get(name).push(info); };
    for (const m of source.matchAll(/\btypedef\s+(?:std::)?(\w+)(?:\s*<[^;\n]*>)?\s+([A-Za-z_]\w*)\s*;/g)) aliases.set(m[2], m[1]);
    const customTypes = [...custom.keys(), ...aliases.keys()].filter(n => /^[A-Za-z_]\w*$/.test(n));
    const pattern = customTypes.length ? new RegExp('\\b(' + customTypes.join('|') + ')(?!\\w)\\s*[*&]*\\s*([A-Za-z_]\\w*)', 'g') : null;
    for (const re of [declaration, pattern].filter(Boolean)) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(source))) {
        let type = aliases.get(m[1]) || m[1];
        type = aliasesToMembers[type] || type;
        let elementType = templateElement(m[0], type);
        const name = m[2], at = m.index + m[0].lastIndexOf(name);
        const tail = source.slice(re.lastIndex);
        if (type === 'auto') {
          const init = /^\s*=\s*(?:std::)?([A-Za-z_]\w*)/.exec(tail)?.[1];
          if (init && found.has(init)) {
            const initial = found.get(init).at(-1);
            type = initial.type; elementType = initial.elementType;
          }
          else if (init && (memberOptions[init] || custom.has(init))) type = init;
        }
        add(name, { type, elementType, at, scope: scopeAt[at], isFunction: /^\s*\(/.test(tail) });
        // Read simple comma-separated declarations such as int a, b, c.
        let end = re.lastIndex;
        for (;;) {
          const next = /^\s*(?:\[[^\]\n]*\])?\s*,\s*[*&]?\s*([A-Za-z_]\w*)(?=\s*[,;)=\[\{])/.exec(source.slice(end));
          if (!next) break;
          const at = end + next[0].lastIndexOf(next[1]);
          add(next[1], { type, elementType, at, scope: scopeAt[at], isFunction: false });
          end += next[0].length;
        }
      }
    }
    lastDoc = doc;
    return cached = { includes, usingStd, usingNames, found, custom, parents, scopeAt };
  }
  function insertOption(entry, qualified, available) {
    const header = entry.headers.find(h => available(h)) || entry.headers[0];
    const missing = !available(header);
    const macro = macroNames.has(entry.name);
    const label = entry.name;
    return {
      label, type: entry.kind, detail: missing ? 'thêm <' + header + '>' : 'std · <' + header + '>',
      apply(view, _option, from, to) {
        const doc = view.state.doc.toString();
        const hasUsing = /\busing\s+namespace\s+std\s*;/.test(doc.slice(0, from)) ||
          new RegExp('\\busing\\s+std::' + label + '\\s*;').test(doc.slice(0, from));
        const prefix = qualified || hasUsing || macro ? '' : 'std::';
        const call = entry.kind === 'function' && !manipulators.has(label) && doc[to] !== '(';
        const insert = prefix + label + (entry.kind === 'namespace' ? '::' : call ? '()' : '');
        const cursor = from + insert.length - (call ? 1 : 0);
        if (!missing) {
          view.dispatch({ changes: { from, to, insert }, selection: { anchor: cursor }, userEvent: 'input.complete', scrollIntoView: true });
          return;
        }
        // Insert the include before the first line, preserving the user's selection position.
        const include = '#include <' + header + '>\n';
        const changes = from === 0 ? [{ from, to, insert: include + insert }] :
          [{ from: 0, insert: include }, { from, to, insert }];
        view.dispatch({ changes, selection: { anchor: cursor + include.length }, userEvent: 'input.complete', scrollIntoView: true });
      },
    };
  }
  const headerOptions = headers.map(label => ({ label, type: 'text', detail: 'thư viện C++' }));
  return context => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos), before = line.text.slice(0, pos - line.from), after = line.text.slice(pos - line.from);
    const include = /^\s*#\s*include\s*[<"]([\w.+/]*)$/.exec(before);
    if (include) {
      const closer = before.includes('"') ? '"' : '>';
      return { from: pos - include[1].length, options: headerOptions.map(option => ({
        ...option, apply: option.label + (after.startsWith(closer) ? '' : closer),
      })), validFor: /^[\w.+/]*$/ };
    }
    const directive = /^\s*#\s*(\w*)$/.exec(before);
    if (directive) return { from: pos - directive[1].length,
      options: split('include define if ifdef ifndef elif else endif pragma undef error').map(label => ({ label, type: 'keyword' })), validFor: /^\w*$/ };
    const token = cm.syntaxTree(state).resolveInner(pos, -1);
    for (let node = token; node; node = node.parent) if (/Comment|String|CharLiteral/.test(node.name)) return null;
    const data = readDocument(state.doc);
    const dependencies = { istream: ['iostream', 'sstream', 'fstream'], ostream: ['iostream', 'sstream', 'fstream'], ios: ['iostream', 'sstream', 'fstream'] };
    const available = h => [h, ...(dependencies[h] || [])].some(header => (data.includes.get(header) ?? Infinity) < pos) ||
      (data.includes.get('bits/stdc++.h') ?? Infinity) < pos;
    const inScope = (name, at = pos) => {
      let scope = data.scopeAt[Math.min(at, data.scopeAt.length - 1)] ?? 0;
      const visible = new Set();
      while (scope >= 0) { visible.add(scope); scope = data.parents[scope]; }
      return (data.found.get(name) || []).filter(s => s.at < at && visible.has(s.scope)).at(-1);
    };
    const member = /\b([A-Za-z_]\w*)\s*(\[[^\]\n]*\]|\.(?:at|front|back|value)\([^()\n]*\))?\s*(\.|->)\s*(\w*)$/.exec(before);
    if (member) {
      const name = member[1];
      const info = inScope(name);
      let type = info?.type;
      if (member[2] || (member[3] === '->' && ['unique_ptr', 'shared_ptr'].includes(type))) type = info?.elementType;
      if (!type && ['cin', 'wcin'].includes(name) && available('iostream')) type = 'istream';
      if (!type && ['cout', 'cerr', 'clog', 'wcout', 'wcerr', 'wclog'].includes(name) && available('iostream')) type = 'ostream';
      if (type && catalog.has(type) && !catalog.get(type).headers.some(available)) return null;
      let labels = memberOptions[type];
      if (!labels && data.custom.has(type)) {
        const scope = data.custom.get(type);
        labels = [...data.found].filter(([, entries]) => entries.some(e => e.scope === scope)).map(([n]) => n);
      }
      if (!labels) return null;
      return { from: pos - member[4].length, validFor: /^\w*$/, options: labels.map(label => ({
        label, type: propertyNames.has(label) ? 'property' : 'method', detail: type,
        apply(view, _option, from, to) {
          const isProperty = propertyNames.has(label) || (data.custom.has(type) &&
            (data.found.get(label) || []).some(e => e.scope === data.custom.get(type) && !e.isFunction));
          const add = !isProperty && view.state.sliceDoc(to, to + 1) !== '(';
          const insert = label + (add ? '()' : '');
          const anchor = from + insert.length - (add && !noArgument.has(label) && !(type === 'bitset' && label === 'count') ? 1 : 0);
          view.dispatch({ changes: { from, to, insert }, selection: { anchor }, userEvent: 'input.complete', scrollIntoView: true });
        },
      })) };
    }
    const nested = /\bstd::(\w+)::(\w*)$/.exec(before);
    if (nested && scoped[nested[1]]) {
      const group = scoped[nested[1]];
      return { from: pos - nested[2].length, validFor: /^\w*$/, options: group.names.map(label => {
        const kind = group.types?.includes(label) ? 'class' :
          nested[1] === 'numbers' ? 'constant' : catalog.get(label)?.kind || 'function';
        const header = nested[1] === 'ranges' && label === 'subrange' ? 'ranges' : group.header;
        return insertOption({ name: label, kind, headers: [header] }, true, available);
      }) };
    }
    const qualified = /\bstd::(\w*)$/.exec(before);
    const word = qualified ? { from: pos - qualified[1].length, text: qualified[1] } : context.matchBefore(/[A-Za-z_]\w*/);
    if (!context.explicit && !word?.text && !qualified) return null;
    const typed = word?.text || '';
    const entries = [...catalog.values()].filter(entry => typed.length >= 2 || entry.headers.some(available));
    const stdOptions = entries.filter(entry => !macroNames.has(entry.name)).map(entry => insertOption(entry, Boolean(qualified), available));
    for (const [name, group] of Object.entries(scoped)) {
      if (typed.length >= 2 || available(group.header))
        stdOptions.push(insertOption({ name, kind: 'namespace', headers: [group.header] }, Boolean(qualified), available));
    }
    if (qualified) return { from: word.from, options: stdOptions, ...(typed.length >= 2 ? { validFor: /^\w*$/ } : {}) };
    const locals = [...data.found.keys()].flatMap(name => {
      const info = inScope(name, word?.from ?? pos);
      return info ? [{ label: name, type: info.isFunction ? 'function' : 'variable', detail: info.type, boost: 10 }] : [];
    });
    const macros = [...macroNames].filter(([, h]) => available(h) || typed.length >= 2).map(([name, h]) =>
      insertOption({ name, kind: name === 'assert' ? 'function' : 'constant', headers: [h] }, true, available));
    return { from: word?.from ?? pos, options: [...locals, ...snippets, ...keywords, ...macros, ...stdOptions],
      ...(typed.length >= 2 ? { validFor: /^\w*$/ } : {}) };
  };
}
