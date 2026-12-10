// Owner dashboard: orders (step 7). Approving gives the stamp in the database
// (approve_order): 1 approved order = 1 stamp, only if the card existed when
// the order was sent, never past the goal.
import { rpc, select } from "./db.js";
import { InputError } from "./errors.js";

export const PAGE_SIZE = 30;
const STATUSES = ["pending", "approved", "rejected"];

const orderId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new InputError("Unknown order");
  return n;
};

const FIELDS =
  "id,name,phone,status,subtotal,delivery_fee,total,exchange_rate,customer_id,stamp_given,created_at,decided_at," +
  "items:order_items(id,product_name,product_name_ar,flavor_name,flavor_name_ar,toppings,quantity,unit_price,line_total)";

// One page of orders with one status, newest first, plus how many are pending.
export async function list(input) {
  const status = STATUSES.includes(input.status) ? input.status : "pending";
  const page = Math.max(0, Math.floor(Number(input.page)) || 0);
  const [rows, pending] = await Promise.all([
    select(
      "orders",
      `select=${FIELDS}&status=eq.${status}&order=created_at.desc,id.desc` +
        `&items.order=id.asc&limit=${PAGE_SIZE + 1}&offset=${page * PAGE_SIZE}`
    ),
    select("orders", "select=id&status=eq.pending")
  ]);
  return {
    status,
    page,
    orders: rows.slice(0, PAGE_SIZE),
    more: rows.length > PAGE_SIZE,
    pending: pending.length
  };
}

// Just the number of pending orders (for the badge, checked every 30 seconds).
export async function pendingCount() {
  const rows = await select("orders", "select=id&status=eq.pending");
  return { pending: rows.length };
}

export async function approve(body) {
  const r = await rpc("approve_order", { p_order_id: orderId(body.id) });
  return {
    ok: true,
    has_card: !!(r && r.has_card),
    stamp_given: !!(r && r.card && r.card.changed),
    stamps: r && r.card ? r.card.stamps : null,
    goal: r && r.card ? r.card.goal : null
  };
}

export async function reject(body) {
  await rpc("reject_order", { p_order_id: orderId(body.id) });
  return { ok: true };
}

// Only rejected orders can be deleted (the database refuses the others).
export async function del(body) {
  await rpc("delete_order", { p_order_id: orderId(body.id) });
  return { ok: true };
}
