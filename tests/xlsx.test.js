// Tests for the small Excel writer used by Export to Excel (step 9).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const src = readFileSync(new URL("../lib/xlsx-lite.js", import.meta.url), "utf8");
const { XlsxLite } = new Function(src + "\nreturn { XlsxLite };")();

test("crc32 and column letters", () => {
  assert.equal(XlsxLite.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(XlsxLite.col), ["A", "Z", "AA", "AB", "ZZ", "AAA"]);
});

test("makes a zip that starts like an .xlsx", () => {
  const bytes = XlsxLite.build([{ name: "Sales", rows: [["Day", "Sales"], ["2026-12-01", 1395000]] }]);
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b); // "PK"
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /xl\/worksheets\/sheet1\.xml/);
  assert.match(text, /<v>1395000<\/v>/);
});

test("Excel can open it: values, Arabic, two sheets, and text that looks like a formula stays text", () => {
  let py;
  try { execFileSync("python3", ["-c", "import openpyxl"]); py = true; } catch { py = false; }
  if (!py) return; // openpyxl not installed here: skip the read-back
  const dir = mkdtempSync(join(tmpdir(), "xlsx-"));
  const f = join(dir, "t.xlsx");
  writeFileSync(f, XlsxLite.build([
    { name: "Sales", rows: [["Day", "Orders", "Sales (LBP)", "Sales ($)"], ["2026-12-01", 2, 1395000, 15.5]], widths: [14, 10, 16, 12] },
    { name: "Top/products?", rows: [["Item", "Sold"], ["كريب & <Nutella>", 5], ["=1+1", 1]] }
  ]));
  const out = execFileSync("python3", ["-c", `
import openpyxl, json, sys
wb = openpyxl.load_workbook(sys.argv[1])
print(json.dumps({n: [[c for c in r] for r in wb[n].iter_rows(values_only=True)] for n in wb.sheetnames}, ensure_ascii=False))
`, f]).toString();
  const book = JSON.parse(out);
  assert.deepEqual(Object.keys(book), ["Sales", "Top products"]);
  assert.deepEqual(book.Sales[1], ["2026-12-01", 2, 1395000, 15.5]);
  assert.deepEqual(book["Top products"][1], ["كريب & <Nutella>", 5]);
  assert.deepEqual(book["Top products"][2], ["=1+1", 1]);
});
