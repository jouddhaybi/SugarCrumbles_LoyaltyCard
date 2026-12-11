// Owner dashboard API. One function for all admin actions: /api/admin?a=<action>
//   login     POST {pin}                       -> sets the login cookie
//   logout    POST                             -> clears it
//   me        GET                              -> who is logged in + business name
//   settings  GET                              -> editable settings
//   settings  POST {stamps_goal, ...}          -> saves them
//   pin       POST {kind, current_pin, new_pin} -> changes the owner or staff PIN
//   products  GET                              -> categories + products with flavors/toppings
//   product-save / product-active / product-delete / product-move      POST
//   category-save / category-delete / category-move                    POST
//   orders    GET ?status=pending|approved|rejected&page=  -> one page of orders + pending count
//   pending   GET                              -> { pending } (badge)
//   order-approve / order-reject / order-delete  POST {id}
//   cards     GET ?q=&page=                    -> cards, search by phone digits or name
//   card      GET ?id=                         -> one card + its last stamp changes
//   card-stamp POST {id, change: 1|-1}  /  card-reset POST {id}  /  card-delete POST {id}
import { rpc, select, update, DbError } from "./_lib/db.js";
import { InputError } from "./_lib/errors.js";
import { WRONG_PIN_DELAY_MS, sleep, action, body, query, cleanPin } from "./_lib/http.js";
import * as products from "./_lib/products.js";
import * as orders from "./_lib/orders.js";
import * as cards from "./_lib/cards.js";
import * as statsLib from "./_lib/stats.js";
import {
  COOKIE,
  getCookie,
  loginCookie,
  logoutCookie,
  makeToken,
  readToken,
  pinVersion
} from "./_lib/session.js";

export const SETTINGS_FIELDS = [
  "stamps_goal",
  "reward_text",
  "reward_text_ar",
  "whatsapp",
  "delivery_fee",
  "exchange_rate"
];

// Product and category actions: all POST, all need the owner logged in.
const PRODUCT_ACTIONS = {
  "product-save": products.saveProduct,
  "product-active": products.setActive,
  "product-delete": products.deleteProduct,
  "product-move": products.moveProduct,
  "category-save": products.saveCategory,
  "category-delete": products.deleteCategory,
  "category-move": products.moveCategory,
  "order-approve": orders.approve,
  "order-reject": orders.reject,
  "order-delete": orders.del,
  "card-stamp": cards.stamp,
  "card-reset": cards.reset,
  "card-delete": cards.del
};

// Read-only actions (GET); they get the query string values.
const GET_ACTIONS = {
  orders: (req) => orders.list({ status: query(req, "status"), page: query(req, "page") }),
  pending: () => orders.pendingCount(),
  cards: (req) => cards.list({ q: query(req, "q"), page: query(req, "page") }),
  card: (req) => cards.detail({ id: query(req, "id") }),
  stats: (req) =>
    statsLib.stats({ from: query(req, "from"), to: query(req, "to"), group: query(req, "group"), product: query(req, "product") })
};

async function ownerPinHash() {
  const rows = await select("settings_private", "id=eq.1&select=owner_pin_hash");
  return rows && rows[0] ? rows[0].owner_pin_hash : null;
}

// Is the request from a logged-in owner whose PIN has not changed since?
async function loggedIn(req) {
  const p = readToken(getCookie(req, COOKIE));
  if (!p || p.role !== "owner") return false;
  return p.v === pinVersion(await ownerPinHash());
}

function toNumber(v, name) {
  const n = Number(String(v ?? "").replace(/[,\s]/g, ""));
  if (!Number.isFinite(n)) throw new InputError(`${name} must be a number`);
  return n;
}

function text(v, name, max = 200) {
  const s = String(v ?? "").trim();
  if (s.length > max) throw new InputError(`${name} is too long`);
  return s || null;
}

// Checks and tidies what the form sent. Throws InputError with a readable message.
export function cleanSettings(input) {
  const out = {};
  if ("stamps_goal" in input) {
    const n = toNumber(input.stamps_goal, "Stamps to fill a card");
    if (!Number.isInteger(n) || n < 1 || n > 100)
      throw new InputError("Stamps to fill a card must be a whole number from 1 to 100");
    out.stamps_goal = n;
  }
  if ("reward_text" in input) out.reward_text = text(input.reward_text, "Reward (English)");
  if ("reward_text_ar" in input)
    out.reward_text_ar = text(input.reward_text_ar, "Reward (Arabic)");
  if ("whatsapp" in input) {
    const d = String(input.whatsapp ?? "").replace(/\D/g, "");
    if (d.length < 7 || d.length > 15)
      throw new InputError("WhatsApp number must have 7 to 15 digits, with the country code");
    out.whatsapp = d;
  }
  if ("delivery_fee" in input) {
    const n = toNumber(input.delivery_fee, "Delivery fee");
    if (n < 0) throw new InputError("Delivery fee can't be negative");
    out.delivery_fee = n;
  }
  if ("exchange_rate" in input) {
    const n = toNumber(input.exchange_rate, "Rate");
    if (n <= 0) throw new InputError("Rate must be more than 0");
    out.exchange_rate = n;
  }
  if (!Object.keys(out).length) throw new InputError("Nothing to save");
  return out;
}

function pick(row) {
  const out = {};
  for (const f of SETTINGS_FIELDS) out[f] = row[f];
  return out;
}

async function readSettings() {
  const rows = await select("settings", "id=eq.1&select=*");
  if (!rows || !rows[0]) throw new DbError("Settings row is missing", 500);
  return rows[0];
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const a = action(req);
  try {
    if (a === "login" && req.method === "POST") {
      const pin = cleanPin(body(req).pin);
      const ok = pin ? await rpc("check_pin", { p_kind: "owner", p_pin: pin }) : false;
      if (ok !== true) {
        await sleep(WRONG_PIN_DELAY_MS);
        return res.status(401).json({ error: "Wrong PIN" });
      }
      const token = makeToken("owner", pinVersion(await ownerPinHash()));
      res.setHeader("Set-Cookie", loginCookie(token));
      return res.json({ ok: true });
    }

    if (a === "logout" && req.method === "POST") {
      res.setHeader("Set-Cookie", logoutCookie());
      return res.json({ ok: true });
    }

    // Everything below needs the owner to be logged in.
    if (!(await loggedIn(req))) {
      return res.status(401).json({ error: "Please log in" });
    }

    if (a === "me" && req.method === "GET") {
      const s = await readSettings();
      return res.json({
        ok: true,
        business_name: s.business_name,
        business_name_ar: s.business_name_ar,
        logo_url: s.logo_url,
        menu_url: s.menu_url,
        card_url: s.card_url,
        menu_on: s.menu_on,
        loyalty_on: s.loyalty_on
      });
    }

    if (a === "settings" && req.method === "GET") {
      return res.json({ settings: pick(await readSettings()) });
    }

    if (a === "settings" && req.method === "POST") {
      const values = cleanSettings(body(req));
      const rows = await update("settings", "id=eq.1", values);
      return res.json({ ok: true, settings: pick(rows[0]) });
    }

    if (a === "pin" && req.method === "POST") {
      const b = body(req);
      const kind = b.kind === "staff" || b.kind === "owner" ? b.kind : null;
      if (!kind) throw new InputError("Choose which PIN to change");
      const current = cleanPin(b.current_pin);
      const ok = current
        ? await rpc("check_pin", { p_kind: "owner", p_pin: current })
        : false;
      if (ok !== true) {
        await sleep(WRONG_PIN_DELAY_MS);
        return res.status(403).json({ error: "Your current owner PIN is wrong" });
      }
      const next = cleanPin(b.new_pin);
      if (!next) throw new InputError("The new PIN must be 4 to 12 digits");
      // The two PINs must differ, or staff could open the owner dashboard.
      const other = kind === "owner" ? "staff" : "owner";
      if ((await rpc("check_pin", { p_kind: other, p_pin: next })) === true)
        throw new InputError("The owner PIN and the staff PIN must be different");
      await rpc("set_pin", { p_kind: kind, p_pin: next });
      if (kind === "owner") {
        // Old logins stop working; keep this one logged in with a fresh cookie.
        const token = makeToken("owner", pinVersion(await ownerPinHash()));
        res.setHeader("Set-Cookie", loginCookie(token));
      }
      return res.json({ ok: true });
    }

    if (a === "products" && req.method === "GET") {
      return res.json(await products.list());
    }

    if (GET_ACTIONS[a] && req.method === "GET") {
      return res.json(await GET_ACTIONS[a](req));
    }

    if (PRODUCT_ACTIONS[a] && req.method === "POST") {
      return res.json(await PRODUCT_ACTIONS[a](body(req)));
    }

    return res.status(404).json({ error: "Unknown action" });
  } catch (e) {
    if (e instanceof InputError) return res.status(400).json({ error: e.message });
    // A message the database raised on purpose (e.g. "Product name is required").
    if (e instanceof DbError && e.code === "P0001")
      return res.status(400).json({ error: e.message });
    console.error("admin api error:", e && e.message);
    return res.status(500).json({ error: "Server error. Please try again." });
  }
}
