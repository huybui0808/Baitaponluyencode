// VI: ID từ Supabase là ID lưu tiến độ và cũng là số hiển thị hiện tại.
// EN: Keep server IDs intact across online, bundled and admin views.
// VI: Các quy tắc trình bày cũ dùng mã trước khi sắp xếp lại danh mục.
// EN: Translate only presentation lookups, keeping account and grading IDs unchanged.
const presentationIds = [
  152, 153, 154, 155, 156, 159, 160, 263, 161, 162, 163, 164, 166, 168, 260, 151,
  169, 171, 173, 174, 175, 176, 177, 178, 179, 180, 182, 183, 184, 185, 189, 191,
  192, 194, 196, 197, 199, 201, 255, 270, 271, 278, 279, 274, 269, 186, 187, 188,
  190, 193, 198, 200, 202, 206, 207, 208, 209, 212, 213, 214, 216, 218, 219, 220,
  275, 215, 221, 222, 224, 226, 227, 230, 231, 232, 234, 258, 256, 228, 229, 233,
  235, 236, 238, 240, 241, 242, 243, 244, 245, 265, 273, 280, 237, 239, 246, 247,
  249, 276, 248, 250,
];

export function presentationId(id) {
  const number = Number(id);
  return number >= 151 && number <= 250 ? presentationIds[number - 151] : number;
}

export function catalogNumber(id) {
  const number = Number(id);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function formatCatalogNumber(id) {
  const number = catalogNumber(id);
  return number === null ? '—' : String(number).padStart(3, '0');
}

export function formatTaskCount(count) {
  const total = Number(count);
  if (!Number.isSafeInteger(total) || total < 0) return '0';
  return total < 100 ? String(total) : Math.floor(total / 100) * 100 + '+';
}

export function toRuntimeTask(task) {
  if (task.source_id != null && Number(task.source_id) !== Number(task.id))
    throw new Error('ID nguồn không khớp ID tài khoản của bài ' + task.id);
  return task;
}

export function toBundledTask(task) {
  const { number, ...rest } = task;
  return rest;
}

export function curateCatalog(tasks) {
  return tasks.map(toRuntimeTask).map(task => ({ ...task, number: catalogNumber(task.id) }))
    .sort((a, b) => a.id - b.id);
}
