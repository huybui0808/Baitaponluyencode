// VI: Giữ nguyên thứ tự và giá trị, căn phải từng cột của ma trận khi hiển thị.
// EN: Align numeric matrix columns without changing the underlying test data.
const matrixOutputs = new Set([66, 142, 235, 236, 237, 238, 239, 247, 264, 273, 276, 280]);
const labeledMatrices = new Set([256, 258]);
const matrixTasks = new Set([
  ...matrixOutputs, ...labeledMatrices, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230,
  231, 232, 233, 234, 240, 241, 242, 243, 244, 245, 246, 248, 249, 250, 257, 265,
]);
const layoutTasks = new Set([...matrixTasks, 65, 67, 68, 72, 74, 92, 139, 143, 149, 269]);
const numericRow = /^[ \t]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:[ \t]+[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)*[ \t]*$/;

export const hasPreservedLayout = id => layoutTasks.has(Number(id));
export function layoutGuide(id) {
  if (!hasPreservedLayout(id)) return '';
  if ([67, 68, 72, 74, 92, 143].includes(Number(id)))
    return 'Giữ đúng vị trí, khoảng trắng và xuống dòng của hình trong mẫu.';
  if (Number(id) === 273)
    return 'Ví dụ tách hai ma trận bằng tiêu đề Ma tran A + B: và Ma tran A x B:. Bộ chấm cũng nhận cách in theo nhãn cũ.';
  return 'Bảng trong ví dụ được căn theo cột. Có thể in khoảng trắng để căn cột; giữ đúng thứ tự và số hàng.';
}

function alignRows(lines) {
  if (!lines.length || !lines.every(line => numericRow.test(line))) return null;
  const rows = lines.map(line => line.trim().split(/[ \t]+/));
  if (!rows.every(row => row.length === rows[0].length)) return null;
  const widths = rows[0].map((_, column) => Math.max(...rows.map(row => row[column].length)));
  return rows.map(row => row.map((value, column) => value.padStart(widths[column])).join(' '));
}

export function formatGridDisplay(id, text) {
  id = Number(id);
  text = String(text ?? '').replace(/\r\n?/g, '\n');
  if ([65, 139, 143, 149, 269].includes(id)) {
    const lines = text.split('\n');
    const suffix = text.endsWith('\n') ? '\n' : '';
    if (suffix) lines.pop();
    const heading = /^([^\n]*?[:=])[ \t]*(.*)$/.exec(lines[0]);
    const header = heading ? heading[1].trimEnd() + '\n' : '';
    if (heading) {
      if (heading[2]) lines[0] = heading[2];
      else lines.shift();
    }
    if (id === 65) {
      const rows = lines.map(line => /^([+-]?\d+)\s+x\s+([+-]?\d+)\s*=\s*([+-]?\d+)$/.exec(line.trim()));
      if (rows.every(Boolean)) {
        const widths = [1, 2, 3].map(i => Math.max(...rows.map(row => row[i].length)));
        return header + rows.map(row => row[1].padStart(widths[0]) + ' x ' +
          row[2].padStart(widths[1]) + ' = ' + row[3].padStart(widths[2])).join('\n') + suffix;
      }
    } else if (lines.every(line => numericRow.test(line))) {
      const rows = lines.map(line => line.trim().split(/[ \t]+/));
      if (id === 143) {
        const bodies = rows.map(row => row.join(' '));
        const width = Math.max(...bodies.map(line => line.length));
        return header + bodies.map(line => ' '.repeat(Math.floor((width - line.length) / 2)) + line).join('\n') + suffix;
      }
      const widths = Array.from({ length: Math.max(...rows.map(row => row.length)) }, (_, column) =>
        Math.max(...rows.map(row => row[column]?.length || 0)));
      return header + rows.map(row => row.map((value, column) => value.padStart(widths[column])).join(' ')).join('\n') + suffix;
    }
    return text;
  }
  if (matrixOutputs.has(id)) {
    const lines = text.split('\n');
    const heading = /^([^\n]*?[:=])[ \t]*(.*)$/.exec(lines[0]);
    const header = heading ? heading[1].trimEnd() : '';
    if (heading) {
      if (heading[2]) lines[0] = heading[2];
      else lines.shift();
    }
    const suffix = text.endsWith('\n') ? '\n' : '';
    if (suffix) lines.pop();
    if (id === 273 && lines.length % 2 === 0) {
      const half = lines.length / 2;
      const first = alignRows(lines.slice(0, half)), second = alignRows(lines.slice(half));
      if (first && second) return 'Ma tran A + B:\n' + first.join('\n') +
        '\nMa tran A x B:\n' + second.join('\n') + suffix;
    }
    const rows = alignRows(lines);
    if (rows) return (header ? header + '\n' : '') + rows.join('\n') + suffix;
    return text;
  }
  if (labeledMatrices.has(id)) {
    const lines = text.split('\n');
    for (let start = 0; start < lines.length;) {
      const matchRow = line => /^(Hang \d+(?: cua ma tran C)?[:=][ \t]*)(.*)$/i.exec(line);
      const group = [];
      let end = start;
      while (end < lines.length) {
        const match = matchRow(lines[end]);
        if (!match || !numericRow.test(match[2])) break;
        group.push(match);
        end++;
      }
      if (group.length) {
        const rows = alignRows(group.map(match => match[2]));
        if (rows) {
          const width = Math.max(...group.map(match => match[1].trimEnd().length));
          rows.forEach((row, index) => {
            lines[start + index] = group[index][1].trimEnd().padEnd(width) + ' ' + row;
          });
        }
        start = end;
      } else start++;
    }
    return lines.join('\n');
  }
  return text;
}

export function formatGridInput(id, input) {
  const text = String(input ?? '').replace(/\r\n?/g, '\n');
  if (!matrixTasks.has(Number(id))) return text;
  const lines = text.split('\n');
  for (let start = 1; start < lines.length;) {
    if (!numericRow.test(lines[start])) { start++; continue; }
    const columns = lines[start].trim().split(/[ \t]+/).length;
    let end = start + 1;
    while (end < lines.length && numericRow.test(lines[end]) &&
      lines[end].trim().split(/[ \t]+/).length === columns) end++;
    const rows = alignRows(lines.slice(start, end));
    if (rows && end - start > 1) lines.splice(start, end - start, ...rows);
    start = end;
  }
  return lines.join('\n');
}

export function formatGridEcho(id, prompts, values) {
  const labels = prompts.slice();
  if (matrixTasks.has(Number(id))) {
    for (let start = 0; start < labels.length;) {
      const key = labels[start].replace(/\d+/g, '#');
      if (!/\bHang \d+/i.test(labels[start])) { start++; continue; }
      let end = start + 1;
      while (end < labels.length && labels[end].replace(/\d+/g, '#') === key) end++;
      const width = Math.max(...labels.slice(start, end).map(label => label.length));
      for (let i = start; i < end; i++) labels[i] = labels[i].padEnd(width);
      start = end;
    }
  }
  return labels.map((label, index) => label + values[index] + '\n').join('');
}
