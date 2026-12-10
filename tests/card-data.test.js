import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// card-data.js is a plain browser script; load it the way the page does.
const src = readFileSync(new URL("../card-data.js", import.meta.url), "utf8");
const { CardData, DB } = new Function(src + "\nreturn { CardData, DB };")();

function fakeFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : null });
    const r = handler(url, opts);
    if (r instanceof Error) throw r;
    return { ok: r.status < 400, status: r.status, text: async () => (r.body === undefined ? "" : JSON.stringify(r.body)) };
  };
  return calls;
}

test("phone: digits only, 7 to 15", () => {
  assert.equal(CardData.cleanPhone("+961 70-123 456"), "96170123456");
  assert.ok(CardData.validPhone("70 123 456"));
  assert.ok(!CardData.validPhone("123456"));
  assert.ok(!CardData.validPhone("1234567890123456"));
});

test("goal comes from the card or the settings, 9 when missing or out of range", () => {
  assert.equal(CardData.goalOf({ goal: 6 }), 6);
  assert.equal(CardData.goalOf({ stamps_goal: 12 }), 12);
  assert.equal(CardData.goalOf({}), 9);
  assert.equal(CardData.goalOf({ stamps_goal: 0 }), 9);
  assert.equal(CardData.goalOf({ stamps_goal: 500 }), 9);
  assert.equal(CardData.goalOf(null), 9);
});

test("stamps shown never go past the goal or below 0", () => {
  assert.equal(CardData.stampsOf({ stamps: 4 }, 9), 4);
  assert.equal(CardData.stampsOf({ stamps: 12 }, 9), 9);
  assert.equal(CardData.stampsOf({ stamps: -1 }, 9), 0);
  assert.equal(CardData.stampsOf({}, 9), 0);
});

test("left text in English and Arabic uses the owner's reward", () => {
  assert.equal(CardData.leftText(8, 9, "a free crepe", "en"), "1 more stamp for a free crepe");
  assert.equal(CardData.leftText(3, 9, "", "en"), "6 more stamps for a free treat");
  assert.equal(CardData.leftText(9, 9, "a free crepe", "en"), "Your reward is ready: a free crepe");
  assert.equal(CardData.leftText(9, 9, "", "en"), "Your free treat is ready!");
  assert.equal(CardData.leftText(8, 9, "كريب مجاني", "ar"), "باقي ختم واحد للحصول على كريب مجاني");
  assert.equal(CardData.leftText(7, 9, "", "ar"), "باقي ختمان لمكافأتك");
  assert.equal(CardData.leftText(4, 9, "", "ar"), "باقي 5 أختام لمكافأتك");
  assert.equal(CardData.leftText(9, 9, "", "ar"), "مكافأتك جاهزة!");
});

test("getCard calls get_card with the public key and clean phone; null means no card", async () => {
  const calls = fakeFetch(() => ({ status: 200, body: null }));
  assert.equal(await CardData.getCard("70 123 456"), null);
  assert.equal(calls[0].url, DB.url + "/rest/v1/rpc/get_card");
  assert.equal(calls[0].opts.method, "POST");
  assert.equal(calls[0].opts.headers.apikey, DB.key);
  assert.ok(!calls[0].opts.headers.Authorization, "no secret or bearer token is sent");
  assert.deepEqual(calls[0].body, { p_phone: "70123456" });
});

test("createCard sends trimmed name and clean phone and returns the card", async () => {
  const card = { name: "Joud", phone: "70123456", stamps: 0, goal: 9 };
  const calls = fakeFetch(() => ({ status: 200, body: card }));
  assert.deepEqual(await CardData.createCard("  Joud ", "+70-123456"), card);
  assert.equal(calls[0].url, DB.url + "/rest/v1/rpc/create_card");
  assert.deepEqual(calls[0].body, { p_name: "Joud", p_phone: "70123456" });
});

test("database refusals carry their message; network errors are marked", async () => {
  fakeFetch(() => ({ status: 400, body: { message: "Enter your name", code: "P0001" } }));
  await assert.rejects(CardData.createCard("", "70123456"), (e) => e.message === "Enter your name" && e.db === true);
  fakeFetch(() => new TypeError("Failed to fetch"));
  await assert.rejects(CardData.getCard("70123456"), (e) => e.message === "network" && e.db === false);
});

test("settings asks only for public card fields", async () => {
  const calls = fakeFetch(() => ({ status: 200, body: [{ stamps_goal: 9, loyalty_on: true }] }));
  const s = await CardData.settings();
  assert.equal(s.stamps_goal, 9);
  assert.match(calls[0].url, /settings\?select=.*stamps_goal.*reward_text.*loyalty_on/);
  assert.ok(!/pin/i.test(calls[0].url));
});
