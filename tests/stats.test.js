// Tests for the Statistics action of the owner dashboard API (step 9).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb } from "./fakedb.js";

process.env.SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SESSION_SECRET = "x".repeat(40);

const { default: handler } = await import("../api/admin.js");
const { periods, cleanFilters } = await import("../api/_lib/stats.js");

let fake, cookie;
function call(q) {
  const req = { method: "GET", query: { a: "stats", ...q }, headers: cookie ? { cookie } : {} };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, setHeader() {},
      status(c) { this.statusCode = c; return this; },
      json(data) { resolve({ status: this.statusCode, body: data }); }
    };
    handler(req, res);
  });
}

// Approved orders on 1, 2 and 9 Dec (Beirut), one pending and one rejected that must not count.
function seed(db) {
  const o = (id, status, at, items) => {
    db.orders.push({ id, customer_id: null, name: "X", phone: "70000000", status, subtotal: 0, delivery_fee: 100000, total: 0,
      exchange_rate: 90000, stamp_given: false, created_at: at, decided_at: null });
    for (const [pid, name, q, t] of items)
      db.order_items.push({ id: db.nextId++, order_id: id, product_id: pid, product_name: name, quantity: q, unit_price: t / q, line_total: t });
  };
  db.orders.length = 0;
  db.order_items.length = 0;
  o(10, "approved", "2026-12-01T08:00:00Z", [[2, "Waffle", 2, 630000], [1, "Crepe", 1, 405000]]);
  o(11, "approved", "2026-12-01T21:30:00Z", [[1, "Crepe", 1, 360000]]); // 23:30 in Beirut: still 1 Dec
  o(12, "approved", "2026-12-01T22:30:00Z", [[3, "Iced latte", 1, 270000]]); // 00:30 in Beirut: 2 Dec
  o(13, "approved", "2026-12-09T10:00:00Z", [[1, "Crepe", 3, 1080000]]);
  o(14, "pending", "2026-12-02T10:00:00Z", [[2, "Waffle", 5, 1575000]]);
  o(15, "rejected", "2026-12-02T10:00:00Z", [[2, "Waffle", 5, 1575000]]);
}

beforeEach(async () => {
  fake = createFakeDb();
  seed(fake.db);
  globalThis.fetch = fake.fetchFake;
  cookie = null;
  const req = { method: "POST", query: { a: "login" }, body: { pin: "5678" }, headers: {} };
  cookie = await new Promise((resolve) => {
    const res = { setHeader(k, v) { if (k === "Set-Cookie") resolve(v.split(";")[0]); }, status() { return this; }, json() {} };
    handler(req, res);
  });
});

test("stats need the owner login", async () => {
  cookie = null;
  assert.equal((await call({ from: "2026-12-01", to: "2026-12-31" })).status, 401);
});

test("by day: only approved orders, Beirut days, every day listed", async () => {
  const r = await call({ from: "2026-12-01", to: "2026-12-10", group: "day" });
  assert.equal(r.status, 200);
  const { rows, totals } = r.body;
  assert.equal(rows.length, 10);
  assert.deepEqual(rows[0], { period: "2026-12-01", orders: 2, items: 4, sales: 1395000, new_customers: 0 });
  assert.deepEqual(rows[1], { period: "2026-12-02", orders: 1, items: 1, sales: 270000, new_customers: 0 });
  assert.equal(rows[2].sales, 0);
  assert.equal(rows[8].sales, 1080000);
  assert.equal(rows[9].new_customers, 2); // Rana and Sami made cards on 10 Dec
  assert.deepEqual(totals, { orders: 4, items: 8, sales: 2745000, new_customers: 2, average: 686250 });
});

test("top products: most sold first, pending and rejected left out", async () => {
  const { top } = (await call({ from: "2026-12-01", to: "2026-12-31" })).body;
  assert.deepEqual(top.map((t) => [t.name, t.quantity, t.sales]), [
    ["Crepe", 5, 1845000], ["Waffle", 2, 630000], ["Iced latte", 1, 270000]
  ]);
});

test("one item: sales and top products only for that item", async () => {
  const { rows, top, totals } = (await call({ from: "2026-12-01", to: "2026-12-31", product: "1" })).body;
  assert.equal(totals.sales, 1845000);
  assert.equal(totals.orders, 3);
  assert.equal(rows[0].sales, 765000);
  assert.deepEqual(top.map((t) => t.name), ["Crepe"]);
});

test("by week (Monday start) and by month", async () => {
  const w = (await call({ from: "2026-12-01", to: "2026-12-13", group: "week" })).body.rows;
  assert.deepEqual(w.map((r) => [r.period, r.sales]), [["2026-11-30", 1665000], ["2026-12-07", 1080000]]);
  const m = (await call({ from: "2026-11-15", to: "2026-12-31", group: "month" })).body.rows;
  assert.deepEqual(m.map((r) => [r.period, r.sales]), [["2026-11-01", 0], ["2026-12-01", 2745000]]);
});

test("bad filters are refused with a clear message", async () => {
  assert.match((await call({ from: "2026-12-10", to: "2026-12-01" })).body.error, /before/);
  assert.match((await call({ from: "2026-02-30", to: "2026-03-01" })).body.error, /date/);
  assert.match((await call({ from: "x", to: "2026-03-01" })).body.error, /date/);
  assert.match((await call({ from: "2020-01-01", to: "2026-03-01" })).body.error, /3 years/);
  assert.match((await call({ from: "2026-12-01", to: "2026-12-02", product: "abc" })).body.error, /Unknown item/);
  assert.equal((await call({ from: "2026-12-01", to: "2026-12-02", product: "1;drop" })).status, 400);
});

test("periods and filters", () => {
  assert.deepEqual(periods("2026-12-30", "2027-01-02", "day"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(periods("2026-01-31", "2026-03-01", "month"), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.equal(cleanFilters({ from: "2026-12-01", to: "2026-12-01", group: "year" }).group, "day");
  assert.equal(cleanFilters({ from: "2026-12-01", to: "2026-12-01", product: "all" }).product, null);
});
