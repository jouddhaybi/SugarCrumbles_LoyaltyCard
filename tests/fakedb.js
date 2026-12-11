// A small in-memory stand-in for the Supabase REST API, used by the tests
// (and by the local browser check). It understands only what api/ uses.
export function createFakeDb() {
  const db = {
    settings: { id: 1, business_name: "Sugar Crumbles", business_name_ar: null, logo_url: null,
      stamps_goal: 9, reward_text: null, reward_text_ar: null, whatsapp: "96170028357",
      delivery_fee: 50000, exchange_rate: 90000, menu_on: true, loyalty_on: true,
      menu_url: "https://suggargrumbles.vercel.app", card_url: "https://sugarcrumblesloyaltycard.vercel.app" },
    pins: { owner: "5678", staff: "1234" },
    hashes: { owner: "hash-5678", staff: "hash-1234" },
    categories: [
      { id: 1, name: "Sweets", name_ar: "حلويات", sort_order: 1, active: true },
      { id: 2, name: "Drinks", name_ar: "مشروبات", sort_order: 2, active: true }
    ],
    products: [
      { id: 1, category_id: 1, name: "Crepe", name_ar: "كريب", description: null, description_ar: null, price: 0, image_url: null, active: true, sort_order: 1 },
      { id: 2, category_id: 1, name: "Waffle", name_ar: "وافل", description: null, description_ar: null, price: 315000, image_url: null, active: true, sort_order: 2 },
      { id: 3, category_id: 2, name: "Iced latte", name_ar: "لاتيه مثلج", description: null, description_ar: null, price: 270000, image_url: null, active: true, sort_order: 1 }
    ],
    product_flavors: [
      { id: 1, product_id: 1, name: "Normal", name_ar: "عادي", price: 315000, active: true, sort_order: 1 },
      { id: 2, product_id: 1, name: "Nutella", name_ar: "نوتيلا", price: 360000, active: true, sort_order: 2 }
    ],
    product_toppings: [
      { id: 1, product_id: 1, name: "Banana", name_ar: "موز", price: 45000, active: true, sort_order: 1 }
    ],
    customers: [
      { id: 1, name: "Rana", phone: "70111222", stamps: 8, created_at: "2026-12-10T10:00:00Z" },
      { id: 2, name: "Sami", phone: "71333444", stamps: 0, created_at: "2026-12-10T11:00:00Z" }
    ],
    orders: [
      { id: 1, customer_id: 1, name: "Rana", phone: "70111222", status: "pending", subtotal: 315000, delivery_fee: 100000, total: 415000, exchange_rate: 90000, stamp_given: false, created_at: "2026-12-10T12:00:00Z", decided_at: null },
      { id: 2, customer_id: null, name: "Walk", phone: "76000000", status: "pending", subtotal: 315000, delivery_fee: 100000, total: 415000, exchange_rate: 90000, stamp_given: false, created_at: "2026-12-10T12:05:00Z", decided_at: null },
      { id: 3, customer_id: 2, name: "Sami", phone: "71333444", status: "rejected", subtotal: 1, delivery_fee: 0, total: 1, exchange_rate: 90000, stamp_given: false, created_at: "2026-12-10T09:00:00Z", decided_at: "2026-12-10T09:10:00Z" }
    ],
    order_items: [
      { id: 1, order_id: 1, product_id: 2, product_name: "Waffle", product_name_ar: "وافل", flavor_name: null, flavor_name_ar: null, toppings: [], quantity: 1, unit_price: 315000, line_total: 315000 },
      { id: 2, order_id: 2, product_id: 1, product_name: "Crepe", product_name_ar: "كريب", flavor_name: "Nutella", flavor_name_ar: "نوتيلا", toppings: [{ id: 1, name: "Banana", name_ar: "موز", price: 45000 }], quantity: 1, unit_price: 405000, line_total: 405000 }
    ],
    stamp_events: [],
    nextId: 100,
    calls: []
  };

  // Same rules as the database's stamp functions.
  function applyStamp(c, delta, source, orderId = null) {
    const goal = db.settings.stamps_goal;
    const after = Math.max(0, Math.min(goal, c.stamps + delta));
    const changed = after !== c.stamps;
    if (changed) {
      db.stamp_events.push({ id: db.nextId++, customer_id: c.id, order_id: orderId, change: delta > 0 ? "add" : "remove",
        amount: after - c.stamps, stamps_after: after, source, created_at: new Date().toISOString() });
      c.stamps = after;
    }
    return { stamps: after, goal, changed };
  }
  function orderRpc(path, body) {
    const o = db.orders.find((x) => x.id === body.p_order_id);
    if (path === "rpc/approve_order") {
      if (!o) return fail("Order not found");
      if (o.status !== "pending") return fail("Order is already " + o.status);
      const c = db.customers.find((x) => x.id === o.customer_id);
      const card = c ? applyStamp(c, 1, "order", o.id) : null;
      Object.assign(o, { status: "approved", decided_at: new Date().toISOString(), stamp_given: !!(card && card.changed) });
      return ok({ order_id: o.id, has_card: !!c, card });
    }
    if (path === "rpc/reject_order") {
      if (!o || o.status !== "pending") return fail("Order not found or not pending");
      Object.assign(o, { status: "rejected", decided_at: new Date().toISOString() });
      return new Response("", { status: 200 });
    }
    if (path === "rpc/delete_order") {
      if (!o || o.status !== "rejected") return fail("Only rejected orders can be deleted");
      db.orders = db.orders.filter((x) => x !== o);
      db.order_items = db.order_items.filter((x) => x.order_id !== o.id);
      return new Response("", { status: 200 });
    }
  }

  const fail = (msg, code = "P0001", status = 400) =>
    new Response(JSON.stringify({ message: msg, code }), { status });
  const ok = (data) => new Response(JSON.stringify(data), { status: 200 });

  // Same rules as the save_product database function.
  function saveProduct(p) {
    const name = String(p.name || "").trim();
    if (!name) return fail("Product name (English) is required");
    if (Number(p.price) < 0) return fail("Price can't be negative");
    if (!p.category_id) return fail("Choose a category");
    if (!db.categories.some((c) => c.id === p.category_id)) return fail("That category no longer exists");
    let prod;
    if (!p.id) {
      const same = db.products.filter((x) => x.category_id === (p.category_id ?? null));
      prod = { id: db.nextId++, sort_order: same.length ? Math.max(...same.map((x) => x.sort_order)) + 1 : 1 };
      db.products.push(prod);
    } else {
      prod = db.products.find((x) => x.id === p.id);
      if (!prod) return fail("That product no longer exists");
    }
    Object.assign(prod, { category_id: p.category_id ?? null, name, name_ar: p.name_ar, description: p.description,
      description_ar: p.description_ar, price: Number(p.price || 0), image_url: p.image_url, active: p.active !== false });
    for (const kind of ["flavors", "toppings"]) {
      const table = "product_" + kind;
      const keep = [];
      for (const [i, x] of (p[kind] || []).entries()) {
        if (!String(x.name || "").trim()) return fail(`Every ${kind.slice(0, -1)} needs an English name`);
        let row;
        if (x.id) {
          row = db[table].find((r) => r.id === x.id && r.product_id === prod.id);
          if (!row) return fail(`A ${kind.slice(0, -1)} does not belong to this product`);
        } else {
          row = { id: db.nextId++, product_id: prod.id };
          db[table].push(row);
        }
        Object.assign(row, { name: x.name.trim(), name_ar: x.name_ar, price: Number(x.price || 0), active: x.active !== false, sort_order: i + 1 });
        keep.push(row.id);
      }
      db[table] = db[table].filter((r) => r.product_id !== prod.id || keep.includes(r.id));
    }
    return ok(prod.id);
  }

  // Same as the database's stats functions (Beirut = UTC+2 here; weeks start Monday).
  const beirutDay = (ts) => new Date(new Date(ts).getTime() + 2 * 3600000).toISOString().slice(0, 10);
  function trunc(day, group) {
    const d = new Date(day + "T00:00:00Z");
    if (group === "month") d.setUTCDate(1);
    if (group === "week") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  function statsRpc(path, b) {
    const inRange = (ts) => beirutDay(ts) >= b.p_from && beirutDay(ts) <= b.p_to;
    const group = ["week", "month"].includes(b.p_group) ? b.p_group : "day";
    const approved = db.orders.filter((o) => o.status === "approved" && inRange(o.created_at));
    const lines = approved.flatMap((o) => db.order_items.filter((i) => i.order_id === o.id).map((i) => ({ ...i, o })));
    const byKey = (rows, key, init, add) => {
      const m = new Map();
      for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, init(r)); add(m.get(k), r); }
      return [...m.values()];
    };
    if (path === "rpc/stats_sales") {
      const ls = lines.filter((l) => b.p_product_id == null || l.product_id === b.p_product_id);
      return byKey(ls, (l) => trunc(beirutDay(l.o.created_at), group),
        (l) => ({ period: trunc(beirutDay(l.o.created_at), group), ids: new Set(), items: 0, sales: 0 }),
        (a, l) => { a.ids.add(l.order_id); a.items += l.quantity; a.sales += l.line_total; })
        .map((a) => ({ period: a.period, orders: a.ids.size, items: a.items, sales: String(a.sales) }))
        .sort((x, y) => (x.period < y.period ? -1 : 1));
    }
    if (path === "rpc/stats_top_products") {
      return byKey(lines, (l) => l.product_id, (l) => ({ product_id: l.product_id, product_name: l.product_name, quantity: 0, sales: 0 }),
        (a, l) => { a.quantity += l.quantity; a.sales += l.line_total; })
        .sort((x, y) => y.quantity - x.quantity || y.sales - x.sales).slice(0, b.p_limit);
    }
    if (path === "rpc/stats_new_customers") {
      return byKey(db.customers.filter((c) => inRange(c.created_at)), (c) => trunc(beirutDay(c.created_at), group),
        (c) => ({ period: trunc(beirutDay(c.created_at), group), new_customers: 0 }), (a) => { a.new_customers++; });
    }
    return [];
  }

  // Tiny PostgREST query reader: eq / is.null filters, order, limit, embeds.
  function query(rows, params) {
    let out = rows.slice();
    for (const [k, v] of params) {
      if (["select", "order", "limit", "offset", "or"].includes(k) || k.includes(".")) continue;
      if (v.startsWith("eq.")) out = out.filter((r) => String(r[k]) === v.slice(3));
      if (v === "is.null") out = out.filter((r) => r[k] === null);
    }
    const or = params.get("or");
    if (or) {
      const conds = or.replace(/^\(|\)$/g, "").split(",").map((c) => c.split("."));
      out = out.filter((r) => conds.some(([f, op, ...rest]) => {
        const v = rest.join(".").replace(/^\*|\*$/g, "");
        return op === "like" ? String(r[f]).includes(v) : String(r[f]).toLowerCase().includes(v.toLowerCase());
      }));
    }
    const order = params.get("order");
    if (order) {
      const keys = order.split(",").map((s) => s.split("."));
      out.sort((a, b) => {
        for (const [f, dir] of keys) {
          if (a[f] !== b[f]) return (a[f] < b[f] ? -1 : 1) * (dir === "desc" ? -1 : 1);
        }
        return 0;
      });
    }
    const off = Number(params.get("offset") || 0);
    if (params.get("limit")) out = out.slice(off, off + Number(params.get("limit")));
    return out;
  }

  async function fetchFake(url, init) {
    const u = new URL(url);
    const path = u.pathname.replace("/rest/v1/", "");
    const body = init.body ? JSON.parse(init.body) : null;
    db.calls.push({ path, method: init.method, body, headers: init.headers });
    if (path === "rpc/check_pin") return ok(db.pins[body.p_kind] === body.p_pin);
    if (path === "rpc/set_pin") {
      db.pins[body.p_kind] = body.p_pin;
      db.hashes[body.p_kind] = "hash-" + body.p_pin;
      return new Response("", { status: 200 });
    }
    if (path === "rpc/save_product") return saveProduct(body.p);
    if (["rpc/approve_order", "rpc/reject_order", "rpc/delete_order"].includes(path)) return orderRpc(path, body);
    if (path === "rpc/change_stamps") {
      if (!["staff", "owner"].includes(body.p_source)) return fail("Bad source");
      const c = db.customers.find((x) => x.phone === body.p_phone);
      if (!c) return fail("No card for this number");
      return ok(applyStamp(c, body.p_delta, body.p_source));
    }
    if (path === "rpc/reset_card") {
      const c = db.customers.find((x) => x.id === body.p_customer_id);
      if (!c) return fail("Card not found");
      db.stamp_events.push({ id: db.nextId++, customer_id: c.id, order_id: null, change: "reset", amount: -c.stamps, stamps_after: 0, source: "owner", created_at: new Date().toISOString() });
      c.stamps = 0;
      return new Response("", { status: 200 });
    }
    if (path.startsWith("rpc/stats_")) return ok(statsRpc(path, body));
    if (path === "settings_private") return ok([{ owner_pin_hash: db.hashes.owner }]);
    if (path === "settings") {
      if (init.method === "PATCH") Object.assign(db.settings, body);
      return ok([db.settings]);
    }
    if (path === "customers" && init.method === "DELETE") {
      const hit = query(db.customers, u.searchParams);
      const gone = (id) => hit.some((h) => h.id === id);
      db.customers = db.customers.filter((r) => !hit.includes(r));
      db.stamp_events = db.stamp_events.filter((e) => !gone(e.customer_id)); // on delete cascade
      db.orders.forEach((o) => { if (gone(o.customer_id)) o.customer_id = null; }); // on delete set null
      return ok(hit);
    }
    if (["customers", "orders", "stamp_events"].includes(path) && init.method === "GET") {
      let rows = query(db[path], u.searchParams);
      if (path === "orders" && (u.searchParams.get("select") || "").includes("items:order_items"))
        rows = rows.map((o) => ({ ...o, items: db.order_items.filter((i) => i.order_id === o.id) }));
      return ok(rows);
    }
    if (!["categories", "products"].includes(path)) return fail("not found", "PGRST", 404);
    const table = db[path];
    if (init.method === "GET") {
      let rows = query(table, u.searchParams);
      if (path === "products" && (u.searchParams.get("select") || "").includes("flavors:")) {
        rows = rows.map((p) => ({ ...p,
          flavors: db.product_flavors.filter((f) => f.product_id === p.id).sort((a, b) => a.sort_order - b.sort_order),
          toppings: db.product_toppings.filter((f) => f.product_id === p.id).sort((a, b) => a.sort_order - b.sort_order) }));
      }
      return ok(rows);
    }
    if (init.method === "POST") {
      const row = { id: db.nextId++, active: true, sort_order: 0, ...body };
      table.push(row);
      return ok([row]);
    }
    const hit = query(table, u.searchParams);
    if (init.method === "PATCH") {
      hit.forEach((r) => Object.assign(r, body));
      return ok(hit);
    }
    if (init.method === "DELETE") {
      db[path] = table.filter((r) => !hit.includes(r));
      if (path === "products") {
        db.product_flavors = db.product_flavors.filter((f) => !hit.some((h) => h.id === f.product_id));
        db.product_toppings = db.product_toppings.filter((f) => !hit.some((h) => h.id === f.product_id));
      }
      return ok(hit);
    }
    return fail("bad method", "PGRST", 405);
  }

  return { db, fetchFake };
}
