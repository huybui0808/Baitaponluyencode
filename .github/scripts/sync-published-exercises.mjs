import fs from "node:fs";
import path from "node:path";
import { catalogNumber, curateCatalog, toRuntimeTask, toBundledTask } from "../../js/catalog-order.js";

const root = process.cwd();
const clientSource = fs.readFileSync(path.join(root, "js", "script.js"), "utf8");
const keyMatch = /\bconst SUPABASE_KEY\s*=\s*["'](sb_publishable_[A-Za-z0-9_-]+)["']/.exec(clientSource);
const urlMatch = /\bconst SUPABASE_URL\s*=\s*["'](https:\/\/[a-z0-9-]+\.supabase\.co)["']/i.exec(clientSource);
if (!keyMatch || !urlMatch) {
  throw new Error("Could not read the public Supabase URL and key from js/script.js.");
}

const supabaseUrl = urlMatch[1];
const publishableKey = keyMatch[1];
const select = [
  "id", "section", "title", "level", "statement", "input", "output", "constraints",
  "knowledge_note", "presentation_rules", "sample_input", "sample_output",
  "test_cases(no,input,output)",
].join(",");
const pageSize = 500;
const rows = [];

for (let offset = 0; ; offset += pageSize) {
  const url = new URL(supabaseUrl + "/rest/v1/problems");
  url.searchParams.set("select", select);
  url.searchParams.set("is_published", "eq.true");
  url.searchParams.set("order", "id.asc");
  url.searchParams.set("limit", String(pageSize));
  url.searchParams.set("offset", String(offset));

  const response = await fetch(url, {
    headers: { apikey: publishableKey, accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error("Supabase returned HTTP " + response.status + " while exporting published problems.");
  }
  const page = await response.json();
  if (!Array.isArray(page)) throw new Error("Supabase returned an invalid problems list.");
  rows.push(...page);
  if (page.length < pageSize) break;
  if (rows.length > 10000) throw new Error("Published problem count exceeded the safety limit.");
}

if (!rows.length) throw new Error("No published problems were returned; refusing to replace the offline catalog.");

const manifestPath = path.join(root, "data", "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const oldPartNumbers = manifest.parts;
if (!Array.isArray(oldPartNumbers) || !oldPartNumbers.length ||
    oldPartNumbers.some((number) => !Number.isInteger(number) || number < 1 || number > 99)) {
  throw new Error("data/manifest.json has an invalid parts list.");
}

const originalParts = [];
for (const number of oldPartNumbers) {
  const partPath = path.join(root, "data", "part" + number + ".json");
  const part = JSON.parse(fs.readFileSync(partPath, "utf8"));
  if (!Array.isArray(part)) throw new Error("data/part" + number + ".json is not a list.");
  originalParts.push(part.map(toRuntimeTask));
}
const originalById = new Map(originalParts.flat().map((task) => [task.id, task]));
const ids = new Set();
let maxPart = 0;
const groups = [];

for (const row of curateCatalog(rows)) {
  const partNumber = Number(/^Phần\s+(\d+)(?:\s|\b)/u.exec(row.section || "")?.[1]);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 99) {
    throw new Error("Problem " + row.id + " has an invalid section number.");
  }
  if (!Number.isInteger(row.id) || row.id < 1 || ids.has(row.id)) {
    throw new Error("Duplicate or invalid problem ID: " + row.id + ".");
  }
  ids.add(row.id);

  const tests = [...(row.test_cases || [])].sort((a, b) => a.no - b.no);
  if (tests.length < 8 || tests.length > 30) {
    throw new Error("Problem " + row.id + " must have between 8 and 30 tests before export.");
  }
  maxPart = Math.max(maxPart, partNumber);
  (groups[partNumber - 1] ||= []).push({
    ...(originalById.get(row.id) || {}),
    id: row.id,
    section: row.section,
    title: row.title,
    level: row.level,
    statement: row.statement ?? "",
    input: row.input ?? "",
    output: row.output ?? "",
    constraints: row.constraints ?? "",
    knowledge_note: row.knowledge_note ?? originalById.get(row.id)?.knowledge_note ?? "",
    presentation_rules: row.presentation_rules ?? originalById.get(row.id)?.presentation_rules ?? "",
    sample_input: row.sample_input ?? "",
    sample_output: row.sample_output ?? "",
    tests: tests.map((test) => ({
      no: test.no,
      input: test.input,
      output: test.output,
    })),
  });
}

const parts = Array.from({ length: maxPart }, (_, index) =>
  (groups[index] || []).sort((a, b) => catalogNumber(a.id) - catalogNumber(b.id)));
let changedFiles = 0;
function writeIfChanged(filePath, content) {
  const current = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : null;
  if (current === content) return;
  fs.writeFileSync(filePath, content, "utf8");
  changedFiles++;
}

writeIfChanged(manifestPath, JSON.stringify({ parts: parts.map((_, index) => index + 1) }, null, 2) + "\n");
for (let index = 0; index < parts.length; index++) {
  const filePath = path.join(root, "data", "part" + (index + 1) + ".json");
  writeIfChanged(filePath, JSON.stringify(parts[index].map(toBundledTask), null, 2) + "\n");
}
console.log("Published problems: " + rows.length + "; changed offline files: " + changedFiles + ".");
