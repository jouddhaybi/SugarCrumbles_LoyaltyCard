// Tests for the Orders and Loyalty cards actions of the owner dashboard API (step 7).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb } from "./fakedb.js";

process.env.SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SESSION_SECRET = "x".repeat(40);

const { default: handler } = await import("../api/admin.js");
const { searchFilter } = await import("../api/_lib/cards.js");

let fake, cookie;
function call(a, { method = "GET", body, q = {} } = {}) {
  const req = { method, query: { a, ...q }, body, headers: cookie ? { cookie } : {} };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(data) { resolve({ status: this.statusCode, body: data }); }
    };
    handler(req, res);
  });
}
const post = (a, body) => call(a, { method: "POST", body });

beforeEach(async () => {
  fake = createFakeDb();
  globalThis.fetch = fake.fetchFake;
  cookie = null;
  const req = { method: "POST", query: { a: "login" }, body: { pin: "5678" }, headers: {} };
  cookie = await new Promise((resolve) => {
    const res = { setHeader(k, v) { if (k === "Set-Cookie") resolve(v.split(";")[0]); }, status() { return this; }, json() {} };
    handler(req, res);
  });
});

test("orders and cards need the owner login (the staff login is not enough)", async () => {
  cookie = null;
  for (const a of ["orders", "pending", "cards", "card"]) assert.equal((await call(a)).status, 401, a);
  for (const a of ["order-approve", "order-reject", "order-delete", "card-stamp", "card-reset", "card-delete"])
    assert.equal((await post(a, { id: 1, change: 1 })).status, 401, a);
  assert.equal(fake.db.orders[0].status, "pending");
  assert.equal(fake.db.customers[0].stamps, 8);
});

test("pending orders list newest first with their items and a pending count", async () => {
  const r = await call("orders");
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "pending");
  assert.deepEqual(r.body.orders.map((o) => o.id), [2, 1]);
  assert.equal(r.body.pending, 2);
  const crepe = r.body.orders[0].items[0];
  assert.equal(crepe.flavor_name, "Nutella");
  assert.equal(crepe.toppings[0].name, "Banana");
  const rej = await call("orders", { q: { status: "rejected" } });
  assert.deepEqual(rej.body.orders.map((o) => o.id), [3]);
  const bad = await call("orders", { q: { status: "drop table" } });
  assert.equal(bad.body.status, "pending", "unknown status falls back to pending");
  assert.deepEqual((await call("pending")).body, { pending: 2 });
});

test("approving an order with a card gives 1 stamp, logged as order", async () => {
  const r = await post("order-approve", { id: 1 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, has_card: true, stamp_given: true, stamps: 9, goal: 9 });
  assert.equal(fake.db.orders.find((o) => o.id === 1).status, "approved");
  assert.equal(fake.db.stamp_events[0].source, "order");
  assert.equal(fake.db.stamp_events[0].order_id, 1);
  const again = await post("order-approve", { id: 1 });
  assert.equal(again.status, 400);
  assert.equal(again.body.error, "Order is already approved");
});

test("approving an order without a card gives no stamp", async () => {
  const r = await post("order-approve", { id: 2 });
  assert.deepEqual(r.body, { ok: true, has_card: false, stamp_given: false, stamps: null, goal: null });
  assert.equal(fake.db.stamp_events.length, 0);
});

test("a full card gets no extra stamp when an order is approved", async () => {
  fake.db.customers[0].stamps = 9;
  const r = await post("order-approve", { id: 1 });
  assert.equal(r.body.stamp_given, false);
  assert.equal(fake.db.customers[0].stamps, 9);
});

test("reject keeps the order with no stamp; only rejected orders can be deleted", async () => {
  assert.equal((await post("order-delete", { id: 1 })).status, 400, "pending can't be deleted");
  assert.equal((await post("order-reject", { id: 1 })).status, 200);
  assert.equal(fake.db.orders.find((o) => o.id === 1).status, "rejected");
  assert.equal(fake.db.customers[0].stamps, 8);
  assert.equal((await post("order-reject", { id: 1 })).status, 400, "can't reject twice");
  assert.equal((await post("order-delete", { id: 1 })).status, 200);
  assert.equal(fake.db.orders.some((o) => o.id === 1), false);
  assert.equal((await post("order-delete", { id: "abc" })).status, 400);
});

test("cards list newest first; search by phone digits or by name", async () => {
  let r = await call("cards");
  assert.deepEqual(r.body.cards.map((c) => c.name), ["Sami", "Rana"]);
  assert.equal(r.body.goal, 9);
  r = await call("cards", { q: { q: "111" } });
  assert.deepEqual(r.body.cards.map((c) => c.name), ["Rana"]);
  r = await call("cards", { q: { q: "sam" } });
  assert.deepEqual(r.body.cards.map((c) => c.name), ["Sami"]);
});

test("search text can't change the database query", () => {
  assert.equal(searchFilter(""), "");
  assert.equal(searchFilter("70 111"), "&or=(phone.like.*70111*)");
  assert.equal(searchFilter("Rana"), "&or=(name.ilike.*Rana*)");
  assert.equal(searchFilter("ra),id.eq.1,(x"), "&or=(phone.like.*1*,name.ilike.*raideq1x*)");
  assert.equal(searchFilter("*,.()"), "");
  assert.equal(searchFilter("رنا"), "&or=(name.ilike.*" + encodeURIComponent("رنا") + "*)");
});

test("a card shows its stamp history; owner can add, remove and reset", async () => {
  let r = await post("card-stamp", { id: 1, change: 1 });
  assert.equal(r.body.card.stamps, 9);
  r = await post("card-stamp", { id: 1, change: 1 });
  assert.equal(r.body.card.stamps, 9, "never past the goal");
  r = await post("card-stamp", { id: 1, change: -1 });
  assert.equal(r.body.card.stamps, 8);
  r = await post("card-reset", { id: 1 });
  assert.equal(r.body.card.stamps, 0);
  assert.deepEqual(r.body.events.map((e) => e.change), ["reset", "remove", "add"]);
  assert.ok(r.body.events.every((e) => e.source === "owner"));
  assert.equal((await post("card-stamp", { id: 1, change: 3 })).status, 400);
  assert.equal((await post("card-reset", { id: 999 })).status, 400);
  assert.equal((await call("card", { q: { id: "999" } })).status, 400);
});

test("owner can delete a card: stamp history goes, orders stay unlinked", async () => {
  await post("card-stamp", { id: 1, change: -1 });
  assert.equal(fake.db.stamp_events.length, 1);
  const r = await post("card-delete", { id: 1 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
  assert.deepEqual(fake.db.customers.map((c) => c.id), [2]);
  assert.equal(fake.db.stamp_events.length, 0);
  const o = fake.db.orders.find((x) => x.id === 1);
  assert.ok(o, "order kept for stats");
  assert.equal(o.customer_id, null);
  assert.equal((await call("card", { q: { id: "1" } })).status, 400);
  assert.equal((await post("card-delete", { id: 1 })).status, 400, "already gone");
  assert.equal((await post("card-delete", { id: "1 or 1=1" })).status, 400);
  assert.equal((await post("card-delete", {})).status, 400);
});

test("deleting a card needs a POST", async () => {
  assert.notEqual((await call("card-delete", { q: { id: "2" } })).status, 200);
  assert.equal(fake.db.customers.length, 2);
});
