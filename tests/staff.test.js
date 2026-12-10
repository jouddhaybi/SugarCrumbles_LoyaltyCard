// Tests for the staff page API, with a fake database in place of Supabase.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SESSION_SECRET = "x".repeat(40);

const { default: handler } = await import("../api/staff.js");
const session = await import("../api/_lib/session.js");

let db, calls;
beforeEach(() => {
  db = {
    goal: 9,
    pins: { owner: "5678", staff: "1234" },
    hashes: { owner: "hash-5678", staff: "hash-1234" },
    customers: { "70111222": { name: "Rana", phone: "70111222", stamps: 8 } },
    events: []
  };
  calls = [];
});

globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  const path = u.pathname.replace("/rest/v1/", "");
  const b = init.body ? JSON.parse(init.body) : null;
  calls.push({ path, body: b });
  assert.equal(init.headers.apikey, "sb_secret_test");
  const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
  const fail = (m) => new Response(JSON.stringify({ message: m, code: "P0001" }), { status: 400 });
  if (path === "rpc/check_pin") return ok(db.pins[b.p_kind] === b.p_pin);
  if (path === "settings_private") return ok([{ staff_pin_hash: db.hashes.staff }]);
  if (path === "rpc/get_card") {
    const c = db.customers[b.p_phone];
    return ok(c ? { ...c, goal: db.goal, reward: null, reward_ar: null } : null);
  }
  if (path === "rpc/change_stamps") {
    const c = db.customers[b.p_phone];
    if (!c) return fail("No card for this number");
    const after = Math.max(0, Math.min(db.goal, c.stamps + b.p_delta));
    const changed = after !== c.stamps;
    if (changed) db.events.push({ phone: c.phone, amount: after - c.stamps, source: b.p_source });
    c.stamps = after;
    return ok({ stamps: after, goal: db.goal, changed });
  }
  return new Response(JSON.stringify({ message: "unexpected " + path }), { status: 500 });
};

function call(a, { method = "GET", body, cookie, q = {} } = {}) {
  const req = { method, query: { a, ...q }, headers: { cookie: cookie || "" }, body };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(d) { resolve({ status: this.statusCode, body: d, headers: this.headers }); }
    };
    handler(req, res);
  });
}

async function login(pin = "1234") {
  const r = await call("login", { method: "POST", body: { pin } });
  const c = r.headers["set-cookie"];
  return { r, cookie: c ? c.split(";")[0] : "" };
}

test("staff PIN logs in with a long-lived staff cookie", async () => {
  const { r, cookie } = await login();
  assert.equal(r.status, 200);
  assert.match(r.headers["set-cookie"], /^staff_session=.+; Path=\/api; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/);
  assert.equal((await call("me", { cookie })).status, 200);
});

test("owner PIN and wrong PINs are refused", async () => {
  for (const pin of ["5678", "0000", "", "12ab"]) {
    const { r } = await login(pin);
    assert.equal(r.status, 401, "pin " + pin);
    assert.equal(r.headers["set-cookie"], undefined);
  }
});

test("nothing works without the staff login", async () => {
  assert.equal((await call("card", { q: { phone: "70111222" } })).status, 401);
  assert.equal((await call("stamp", { method: "POST", body: { phone: "70111222", change: 1 } })).status, 401);
  assert.equal(db.customers["70111222"].stamps, 8);
});

test("an owner cookie does not open the staff page", async () => {
  const token = session.makeToken("owner", session.pinVersion(db.hashes.staff));
  const r = await call("card", { cookie: "staff_session=" + token, q: { phone: "70111222" } });
  assert.equal(r.status, 401);
});

test("changing the staff PIN logs out staff phones", async () => {
  const { cookie } = await login();
  db.hashes.staff = "hash-9999";
  assert.equal((await call("me", { cookie })).status, 401);
});

test("look up a card by phone (any format); unknown number is 404", async () => {
  const { cookie } = await login();
  const r = await call("card", { cookie, q: { phone: "70 111-222" } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { name: "Rana", phone: "70111222", stamps: 8, goal: 9, reward: null, reward_ar: null });
  assert.equal((await call("card", { cookie, q: { phone: "71000000" } })).status, 404);
  assert.equal((await call("card", { cookie, q: { phone: "12" } })).status, 400);
});

test("add and remove stamps, saved as staff, never past the goal or below 0", async () => {
  const { cookie } = await login();
  let r = await call("stamp", { method: "POST", cookie, body: { phone: "70111222", change: 1 } });
  assert.equal(r.body.stamps, 9);
  assert.equal(r.body.changed, true);
  r = await call("stamp", { method: "POST", cookie, body: { phone: "70111222", change: 1 } });
  assert.equal(r.body.stamps, 9);
  assert.equal(r.body.changed, false, "a full card stays full");
  r = await call("stamp", { method: "POST", cookie, body: { phone: "70111222", change: -1 } });
  assert.equal(r.body.stamps, 8);
  assert.deepEqual(db.events.map((e) => e.source), ["staff", "staff"]);
});

test("only +1 or -1; no card means 404", async () => {
  const { cookie } = await login();
  for (const change of [2, -5, 0, "x"]) {
    const r = await call("stamp", { method: "POST", cookie, body: { phone: "70111222", change } });
    assert.equal(r.status, 400, "change " + change);
  }
  const r = await call("stamp", { method: "POST", cookie, body: { phone: "71000000", change: 1 } });
  assert.equal(r.status, 404);
  assert.equal(r.body.error, "No card for this number");
});

test("there is no reset or redeem for staff", async () => {
  const { cookie } = await login();
  for (const a of ["reset", "redeem"]) {
    assert.equal((await call(a, { method: "POST", cookie, body: { phone: "70111222" } })).status, 404);
  }
});
