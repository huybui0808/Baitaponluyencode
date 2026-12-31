// VI: Chỉ ghép bản xem trước khi tìm được lời nhắc và các dòng input tương ứng.
// EN: This display is an estimate. The original stdout is always kept separately.
export function consolePreview(source, input, stdout) {
  const lines = String(input ?? '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (!lines.length || !stdout) return null;

  const prompts = [];
  const literal = /\b(?:std::)?cout\s*<<\s*("(?:\\.|[^"\\])*")\s*;/g;
  const nextOutput = /\b(?:std::)?cout\s*<</g;
  const read = /\b(?:std::)?cin\s*>>|\b(?:std::)?getline\s*\(\s*(?:std::)?cin\b/;
  for (const match of String(source ?? '').matchAll(literal)) {
    let prompt;
    try { prompt = JSON.parse(match[1]); } catch { continue; }
    if (!/[:=][ \t]*$/.test(prompt) || /[\r\n]/.test(prompt)) continue;
    const start = match.index + match[0].length;
    nextOutput.lastIndex = start;
    const end = nextOutput.exec(source)?.index ?? source.length;
    if (read.test(source.slice(start, end))) prompts.push(prompt);
  }
  if (prompts.length !== lines.length) return null;

  let cursor = 0, preview = '';
  for (let i = 0; i < prompts.length; i++) {
    const at = stdout.indexOf(prompts[i], cursor);
    if (at < 0) return null;
    const end = at + prompts[i].length;
    if (stdout[end] === '\n') return null;
    preview += stdout.slice(cursor, end) + lines[i] + '\n';
    cursor = end;
  }
  return preview + stdout.slice(cursor);
}
