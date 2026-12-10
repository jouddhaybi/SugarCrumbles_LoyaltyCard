// Tests for the owner dashboard API, with a fake database in place of Supabase.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SESSION_SECRET = "x".repeat(40);

const { default: handler, cleanSettings } = await import("../api/admin.js");
const session = await import("../api/_lib/session.js");

// ---- fake database ----
let db, calls;
function resetDb() {
  db = {
    settings: { id: 1, business_name: "Sugar Crumbles", business_name_ar: null, logo_url: null,
      stamps_goal: 9, reward_text: null, reward_text_ar: null, whatsapp: "96170028357",
      delivery_fee: 50000, exchange_rate: 90000, menu_on: true, loyalty_on: true,
      menu_url: "https://menu.example.com", card_url: "https://card.example.com" },
    pins: { owner: "5678", staff: "1234" },
    hashes: { owner: "hash-5678", staff: "hash-1234" }
  };
  calls = [];
}
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  const path = u.pathname.replace("/rest/v1/", "");
  calls.push({ path, method: init.method, headers: init.headers });
  assert.equal(init.headers.apikey, "sb_secret_test");
  assert.equal(init.headers.Authorization, undefined, "new secret keys must not go in Authorization");
  const body = init.body ? JSON.parse(init.body) : null;
  const ok = (data) => new Response(JSON.stringify(data), { status: 200 });
  if (path === "rpc/check_pin") return ok(db.pins[body.p_kind] === body.p_pin);
  if (path === "rpc/set_pin") {
    db.pins[body.p_kind] = body.p_pin;
    db.hashes[body.p_kind] = "hash-" + body.p_pin;
    return new Response("", { status: 200 });
  }
  if (path === "settings_private") return ok([{ owner_pin_hash: db.hashes.owner }]);
  if (path === "settings" && init.method === "GET") return ok([db.settings]);
  if (path === "settings" && init.method === "PATCH") {
    Object.assign(db.settings, body);
    return ok([db.settings]);
  }
  return new Response(JSON.stringify({ message: "not found" }), { status: 404 });
};

// ---- fake request / response ----
function call(a, { method = "GET", body, cookie } = {}) {
  const req = { method, query: { a }, body, headers: cookie ? { cookie } : {} };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(data) { resolve({ status: this.statusCode, body: data, headers: this.headers }); }
    };
    handler(req, res);
  });
}
const cookieFrom = (r) => r.headers["set-cookie"].split(";")[0];
async function login(pin = "5678") {
  const r = await call("login", { method: "POST", body: { pin } });
  assert.equal(r.status, 200);
  return cookieFrom(r);
}

beforeEach(resetDb);

test("wrong PIN is refused", async () => {
  const r = await call("login", { method: "POST", body: { pin: "0000" } });
  assert.equal(r.status, 401);
  assert.equal(r.headers["set-cookie"], undefined);
});

test("staff PIN does not open the owner dashboard", async () => {
  const r = await call("login", { method: "POST", body: { pin: "1234" } });
  assert.equal(r.status, 401);
});

test("empty or non-digit PIN is refused without asking the database", async () => {
  for (const pin of ["", "12", "abcd", null]) {
    const r = await call("login", { method: "POST", body: { pin } });
    assert.equal(r.status, 401);
  }
  assert.equal(calls.filter((c) => c.path === "rpc/check_pin").length, 0);
});

test("owner PIN logs in with a safe cookie", async () => {
  const r = await call("login", { method: "POST", body: { pin: "5678" } });
  assert.equal(r.status, 200);
  const c = r.headers["set-cookie"];
  for (const part of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/api", "Max-Age=43200"])
    assert.ok(c.includes(part), "cookie has " + part);
});

test("pages need a login", async () => {
  for (const a of ["me", "settings"]) assert.equal((await call(a)).status, 401);
  assert.equal((await call("settings", { method: "POST", body: { stamps_goal: 5 } })).status, 401);
  assert.equal((await call("pin", { method: "POST", body: {} })).status, 401);
});

test("a forged or expired cookie is refused", async () => {
  const good = (await login()).split("=")[1];
  const [data] = decodeURIComponent(good).split(".");
  assert.equal((await call("me", { cookie: `owner_session=${data}.fakesig` })).status, 401);
  const old = session.makeToken("owner", session.pinVersion("hash-5678"), Date.now() - 13 * 3600e3);
  assert.equal((await call("me", { cookie: `owner_session=${old}` })).status, 401);
});

test("logged in: me and settings are returned", async () => {
  const cookie = await login();
  const me = await call("me", { cookie });
  assert.equal(me.body.business_name, "Sugar Crumbles");
  // the QR page needs the two addresses and which parts are on
  assert.equal(me.body.card_url, "https://card.example.com");
  assert.equal(me.body.menu_url, "https://menu.example.com");
  assert.equal(me.body.menu_on, true);
  assert.equal(me.body.loyalty_on, true);
  const s = await call("settings", { cookie });
  assert.deepEqual(Object.keys(s.body.settings).sort(),
    ["delivery_fee", "exchange_rate", "reward_text", "reward_text_ar", "stamps_goal", "whatsapp"]);
});

test("saving settings cleans the values", async () => {
  const cookie = await login();
  const r = await call("settings", { method: "POST", cookie, body: {
    stamps_goal: "10", reward_text: "  A free crepe ", reward_text_ar: "كريب مجاني",
    whatsapp: "+961 70 028 357", delivery_fee: "60,000", exchange_rate: "89,500" } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.settings, { stamps_goal: 10, reward_text: "A free crepe",
    reward_text_ar: "كريب مجاني", whatsapp: "96170028357", delivery_fee: 60000, exchange_rate: 89500 });
});

test("bad settings are refused with a clear message", () => {
  assert.throws(() => cleanSettings({ stamps_goal: "0" }), /1 to 100/);
  assert.throws(() => cleanSettings({ stamps_goal: "2.5" }), /whole number/);
  assert.throws(() => cleanSettings({ stamps_goal: "abc" }), /number/);
  assert.throws(() => cleanSettings({ whatsapp: "123" }), /7 to 15 digits/);
  assert.throws(() => cleanSettings({ delivery_fee: "-1" }), /negative/);
  assert.throws(() => cleanSettings({ exchange_rate: "0" }), /more than 0/);
  assert.throws(() => cleanSettings({ reward_text: "x".repeat(201) }), /too long/);
  assert.throws(() => cleanSettings({}), /Nothing/);
});

test("other columns can't be changed through settings", () => {
  const out = cleanSettings({ stamps_goal: 5, business_name: "Hacked", menu_on: false,
    menu_url: "https://evil.example", card_url: "https://evil.example" });
  assert.deepEqual(out, { stamps_goal: 5 });
});

test("changing the staff PIN needs the current owner PIN", async () => {
  const cookie = await login();
  let r = await call("pin", { method: "POST", cookie, body: { kind: "staff", current_pin: "0000", new_pin: "4321" } });
  assert.equal(r.status, 403);
  assert.equal(db.pins.staff, "1234");
  r = await call("pin", { method: "POST", cookie, body: { kind: "staff", current_pin: "5678", new_pin: "4321" } });
  assert.equal(r.status, 200);
  assert.equal(db.pins.staff, "4321");
  // owner stays logged in
  assert.equal((await call("me", { cookie })).status, 200);
});

test("the two PINs must be different", async () => {
  const cookie = await login();
  const r = await call("pin", { method: "POST", cookie, body: { kind: "staff", current_pin: "5678", new_pin: "5678" } });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /different/);
});

test("new PIN must be 4 to 12 digits", async () => {
  const cookie = await login();
  const r = await call("pin", { method: "POST", cookie, body: { kind: "owner", current_pin: "5678", new_pin: "12" } });
  assert.equal(r.status, 400);
});

test("changing the owner PIN logs out other devices but keeps this one", async () => {
  const phoneA = await login();
  const phoneB = await login();
  const r = await call("pin", { method: "POST", cookie: phoneA, body: { kind: "owner", current_pin: "5678", new_pin: "9999" } });
  assert.equal(r.status, 200);
  const fresh = cookieFrom(r);
  assert.equal((await call("me", { cookie: phoneB })).status, 401);
  assert.equal((await call("me", { cookie: phoneA })).status, 401);
  assert.equal((await call("me", { cookie: fresh })).status, 200);
  assert.equal((await call("login", { method: "POST", body: { pin: "5678" } })).status, 401);
  assert.equal((await call("login", { method: "POST", body: { pin: "9999" } })).status, 200);
});

test("logout clears the cookie", async () => {
  const r = await call("logout", { method: "POST" });
  assert.ok(r.headers["set-cookie"].includes("Max-Age=0"));
});

test("unknown action", async () => {
  const cookie = await login();
  assert.equal((await call("nope", { cookie })).status, 404);
});
