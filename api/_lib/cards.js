// Owner dashboard: loyalty cards (step 7). The owner can add or remove a stamp
// reset or delete a card; every change is logged in stamp_events as "owner".
import { rpc, select, remove } from "./db.js";
import { InputError } from "./errors.js";

export const PAGE_SIZE = 50;

const cardId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new InputError("Unknown card");
  return n;
};

// Search text: digits look in the phone, letters look in the name.
// Only letters, digits and spaces are kept, so nothing can change the query.
export function searchFilter(q) {
  const s = String(q ?? "").normalize("NFC").replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 40);
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  const parts = [];
  if (digits) parts.push(`phone.like.*${digits}*`);
  if (/\p{L}/u.test(s)) parts.push(`name.ilike.*${encodeURIComponent(s)}*`);
  return parts.length ? `&or=(${parts.join(",")})` : "";
}

async function goal() {
  const st = await select("settings", "id=eq.1&select=stamps_goal");
  return (st && st[0] && st[0].stamps_goal) || 9;
}

export async function list(input) {
  const page = Math.max(0, Math.floor(Number(input.page)) || 0);
  const [rows, g] = await Promise.all([
    select(
      "customers",
      "select=id,name,phone,stamps,created_at&order=created_at.desc,id.desc" +
        searchFilter(input.q) +
        `&limit=${PAGE_SIZE + 1}&offset=${page * PAGE_SIZE}`
    ),
    goal()
  ]);
  return { cards: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE, page, goal: g };
}

// One card with its last 30 stamp changes.
export async function detail(input) {
  const id = cardId(input.id);
  const [rows, events, g] = await Promise.all([
    select("customers", `id=eq.${id}&select=id,name,phone,stamps,created_at`),
    select(
      "stamp_events",
      `customer_id=eq.${id}&select=id,order_id,change,amount,stamps_after,source,created_at&order=created_at.desc,id.desc&limit=30`
    ),
    goal()
  ]);
  if (!rows || !rows[0]) throw new InputError("That card no longer exists");
  return { card: rows[0], events, goal: g };
}

export async function stamp(body) {
  const id = cardId(body.id);
  const change = Number(body.change);
  if (change !== 1 && change !== -1) throw new InputError("Change must be 1 or -1");
  const rows = await select("customers", `id=eq.${id}&select=phone`);
  if (!rows || !rows[0]) throw new InputError("That card no longer exists");
  await rpc("change_stamps", { p_phone: rows[0].phone, p_delta: change, p_source: "owner" });
  return detail({ id });
}

export async function reset(body) {
  const id = cardId(body.id);
  await rpc("reset_card", { p_customer_id: id });
  return detail({ id });
}

// Delete a card for good. Its stamp history goes with it (the database
// cascades); its orders stay for the sales stats, just no longer linked.
export async function del(body) {
  const id = cardId(body.id);
  const rows = await remove("customers", `id=eq.${id}`);
  if (!rows || !rows.length) throw new InputError("That card no longer exists");
  return { ok: true };
}
