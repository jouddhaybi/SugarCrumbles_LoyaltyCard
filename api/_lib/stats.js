// Owner dashboard: statistics (step 9). Only APPROVED orders count as sales
// (Joud's choice). Days follow the business's time zone (Asia/Beirut); the
// database functions do the grouping. Sales are item totals in LBP, without
// the delivery fee.
import { rpc } from "./db.js";
import { InputError } from "./errors.js";

export const GROUPS = ["day", "week", "month"];
export const MAX_DAYS = 1100; // about 3 years in one view

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function toDate(s, label) {
  const v = String(s || "");
  const d = new Date(v + "T00:00:00Z");
  if (!DATE.test(v) || isNaN(d) || d.toISOString().slice(0, 10) !== v)
    throw new InputError(label + " must be a date like 2026-12-31");
  return d;
}

const iso = (d) => d.toISOString().slice(0, 10);

// Start of the period a date falls in (weeks start on Monday, like Postgres).
export function periodStart(d, group) {
  const x = new Date(d);
  if (group === "month") x.setUTCDate(1);
  if (group === "week") x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
}

// Every period from `from` to `to`, so days with no sales show as 0.
export function periods(from, to, group) {
  const out = [];
  let x = periodStart(toDate(from, "From"), group);
  const end = toDate(to, "To");
  while (x <= end) {
    out.push(iso(x));
    if (group === "month") x.setUTCMonth(x.getUTCMonth() + 1);
    else x.setUTCDate(x.getUTCDate() + (group === "week" ? 7 : 1));
  }
  return out;
}

export function cleanFilters(input) {
  const from = toDate(input.from, "From");
  const to = toDate(input.to, "To");
  if (from > to) throw new InputError("The first date must be before the second");
  if ((to - from) / 86400000 + 1 > MAX_DAYS) throw new InputError("Pick at most 3 years at a time");
  const group = GROUPS.includes(input.group) ? input.group : "day";
  let product = null;
  if (input.product !== undefined && input.product !== null && input.product !== "" && input.product !== "all") {
    product = Number(input.product);
    if (!Number.isInteger(product) || product <= 0) throw new InputError("Unknown item");
  }
  return { from: iso(from), to: iso(to), group, product };
}

const num = (v) => Number(v) || 0;

export async function stats(input) {
  const f = cleanFilters(input);
  const [sales, top, custs] = await Promise.all([
    rpc("stats_sales", { p_from: f.from, p_to: f.to, p_group: f.group, p_product_id: f.product }),
    rpc("stats_top_products", { p_from: f.from, p_to: f.to, p_limit: 100 }),
    rpc("stats_new_customers", { p_from: f.from, p_to: f.to, p_group: f.group })
  ]);
  const byS = new Map((sales || []).map((r) => [String(r.period).slice(0, 10), r]));
  const byC = new Map((custs || []).map((r) => [String(r.period).slice(0, 10), r]));
  const rows = periods(f.from, f.to, f.group).map((p) => {
    const s = byS.get(p) || {};
    return {
      period: p,
      orders: num(s.orders),
      items: num(s.items),
      sales: num(s.sales),
      new_customers: num((byC.get(p) || {}).new_customers)
    };
  });
  let topRows = (top || []).map((r) => ({
    product_id: r.product_id,
    name: r.product_name || "",
    quantity: num(r.quantity),
    sales: num(r.sales)
  }));
  if (f.product) topRows = topRows.filter((r) => r.product_id === f.product);
  const totals = rows.reduce(
    (t, r) => {
      t.orders += r.orders;
      t.items += r.items;
      t.sales += r.sales;
      t.new_customers += r.new_customers;
      return t;
    },
    { orders: 0, items: 0, sales: 0, new_customers: 0 }
  );
  totals.average = totals.orders ? Math.round(totals.sales / totals.orders) : 0;
  return { filters: f, rows, top: topRows, totals };
}
