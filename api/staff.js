// Staff page API: /api/staff?a=<action>
//   login   POST {pin}            -> checks the STAFF PIN, sets the staff cookie
//   logout  POST                  -> clears it
//   me      GET                   -> 200 when logged in
//   card    GET  ?phone=          -> { name, phone, stamps, goal, reward } or 404
//   stamp   POST {phone, change}  -> change is 1 (add) or -1 (remove); saved as "staff"
// Resetting a full card is for the owner only (owner dashboard).
import { rpc, select, DbError } from "./_lib/db.js";
import { InputError } from "./_lib/errors.js";
import { WRONG_PIN_DELAY_MS, sleep, action, body, query, cleanPin } from "./_lib/http.js";
import {
  STAFF_COOKIE,
  STAFF_HOURS,
  getCookie,
  loginCookie,
  logoutCookie,
  makeToken,
  readToken,
  pinVersion
} from "./_lib/session.js";

async function staffPinHash() {
  const rows = await select("settings_private", "id=eq.1&select=staff_pin_hash");
  return rows && rows[0] ? rows[0].staff_pin_hash : null;
}

// Logged in with the staff PIN, and that PIN has not changed since.
async function loggedIn(req) {
  const p = readToken(getCookie(req, STAFF_COOKIE));
  if (!p || p.role !== "staff") return false;
  return p.v === pinVersion(await staffPinHash());
}

export function cleanPhone(v) {
  const d = String(v ?? "").replace(/\D/g, "");
  if (d.length < 7 || d.length > 15) throw new InputError("Enter a valid phone number");
  return d;
}

async function card(phone) {
  const c = await rpc("get_card", { p_phone: phone });
  if (!c) return null;
  return { name: c.name, phone: c.phone, stamps: c.stamps, goal: c.goal, reward: c.reward, reward_ar: c.reward_ar };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const a = action(req);
  try {
    if (a === "login" && req.method === "POST") {
      const pin = cleanPin(body(req).pin);
      const ok = pin ? await rpc("check_pin", { p_kind: "staff", p_pin: pin }) : false;
      if (ok !== true) {
        await sleep(WRONG_PIN_DELAY_MS);
        return res.status(401).json({ error: "Wrong PIN" });
      }
      const token = makeToken("staff", pinVersion(await staffPinHash()), Date.now(), STAFF_HOURS);
      res.setHeader("Set-Cookie", loginCookie(token, STAFF_COOKIE, STAFF_HOURS));
      return res.json({ ok: true });
    }

    if (a === "logout" && req.method === "POST") {
      res.setHeader("Set-Cookie", logoutCookie(STAFF_COOKIE));
      return res.json({ ok: true });
    }

    if (!(await loggedIn(req))) {
      return res.status(401).json({ error: "Please log in" });
    }

    if (a === "me" && req.method === "GET") return res.json({ ok: true });

    if (a === "card" && req.method === "GET") {
      const c = await card(cleanPhone(query(req, "phone")));
      if (!c) return res.status(404).json({ error: "No card for this number" });
      return res.json(c);
    }

    if (a === "stamp" && req.method === "POST") {
      const b = body(req);
      const phone = cleanPhone(b.phone);
      const change = Number(b.change);
      if (change !== 1 && change !== -1) throw new InputError("Change must be 1 or -1");
      const r = await rpc("change_stamps", { p_phone: phone, p_delta: change, p_source: "staff" });
      const c = await card(phone);
      return res.json({ ...c, changed: !!(r && r.changed) });
    }

    return res.status(404).json({ error: "Unknown action" });
  } catch (e) {
    if (e instanceof InputError) return res.status(400).json({ error: e.message });
    if (e instanceof DbError && e.code === "P0001") {
      const status = /no card/i.test(e.message) ? 404 : 400;
      return res.status(status).json({ error: e.message });
    }
    console.error("staff api error:", e && e.message);
    return res.status(500).json({ error: "Server error. Please try again." });
  }
}
