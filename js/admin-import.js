// VI: Phân biệt thay đề thật với các lần chỉ cập nhật test hoặc ràng buộc.
// EN: Distinguish replaced exercises from test-case or constraint-only edits.
export const MAX_AUTO_RESET_PROBLEMS = 50;

export function exceedsAutoResetLimit(count) {
  return !Number.isInteger(count) || count < 0 || count > MAX_AUTO_RESET_PROBLEMS;
}

function comparableText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLocaleLowerCase("vi")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function fieldChanged(existing, incoming, field) {
  return comparableText(existing?.[field]) !== comparableText(incoming?.[field]);
}

export function isProblemReplacement(existing, incoming) {
  return Boolean(existing && incoming && fieldChanged(existing, incoming, "title") &&
    fieldChanged(existing, incoming, "statement"));
}

export function findReplacedProblems(tasks, existingById) {
  return tasks.filter((task) => isProblemReplacement(existingById.get(task.id), task));
}
