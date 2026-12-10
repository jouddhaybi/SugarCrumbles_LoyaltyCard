// Owner dashboard: categories and products (with flavors and toppings).
// All prices are in LBP. Each export takes the request body and returns JSON data.
import { rpc, select, update, insert, remove } from "./db.js";
import { InputError } from "./errors.js";

const id = (v, what = "item") => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new InputError(`Unknown ${what}`);
  return n;
};
const text = (v, name, max, required = false) => {
  const s = String(v ?? "").trim();
  if (required && !s) throw new InputError(`${name} is required`);
  if (s.length > max) throw new InputError(`${name} is too long (max ${max} characters)`);
  return s || null;
};
const price = (v, name) => {
  const s = String(v ?? "").replace(/[,\s]/g, "");
  const n = s === "" ? 0 : Number(s);
  if (!Number.isFinite(n)) throw new InputError(`${name} must be a number`);
  if (n < 0) throw new InputError(`${name} can't be negative`);
  if (n > 1e11) throw new InputError(`${name} is too big`);
  return Math.round(n);
};
const missing = (msg) => {
  throw new InputError(msg);
};
const bool = (v, dflt = true) => (v === undefined || v === null ? dflt : v === true || v === "true");

// Everything the Products tab needs, in display order.
export async function list() {
  const [categories, products] = await Promise.all([
    select("categories", "select=*&order=sort_order.asc,id.asc"),
    select(
      "products",
      "select=*,flavors:product_flavors(*),toppings:product_toppings(*)" +
        "&order=sort_order.asc,id.asc" +
        "&flavors.order=sort_order.asc,id.asc" +
        "&toppings.order=sort_order.asc,id.asc"
    )
  ]);
  return { categories, products };
}

// Checks and tidies a product from the edit form (throws InputError).
export function cleanProduct(p) {
  if (!p || typeof p !== "object") throw new InputError("Nothing to save");
  const extras = (list, kind) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) throw new InputError(`${kind} must be a list`);
    if (list.length > 50) throw new InputError(`Too many ${kind.toLowerCase()} (max 50)`);
    return list.map((x, i) => ({
      ...(x && x.id ? { id: id(x.id, kind.slice(0, -1).toLowerCase()) } : {}),
      name: text(x && x.name, `${kind} ${i + 1}: name (English)`, 80, true),
      name_ar: text(x && x.name_ar, `${kind} ${i + 1}: name (Arabic)`, 80),
      price: price(x && x.price, `${kind} ${i + 1}: price`),
      active: bool(x && x.active)
    }));
  };
  const image = text(p.image_url, "Photo link", 500);
  if (image && !/^https:\/\//i.test(image))
    throw new InputError("Photo link must start with https://");
  return {
    ...(p.id ? { id: id(p.id, "product") } : {}),
    name: text(p.name, "Name (English)", 80, true),
    name_ar: text(p.name_ar, "Name (Arabic)", 80),
    category_id: p.category_id ? id(p.category_id, "category") : missing("Choose a category"),
    description: text(p.description, "Description (English)", 500),
    description_ar: text(p.description_ar, "Description (Arabic)", 500),
    price: price(p.price, "Item price"),
    image_url: image,
    active: bool(p.active),
    flavors: extras(p.flavors, "Flavors"),
    toppings: extras(p.toppings, "Toppings")
  };
}

export async function saveProduct(body) {
  const productId = await rpc("save_product", { p: cleanProduct(body.product) });
  return { ok: true, id: productId };
}

export async function setActive(body) {
  const rows = await update("products", `id=eq.${id(body.id, "product")}`, {
    active: bool(body.active, false)
  });
  if (!rows.length) throw new InputError("That product no longer exists");
  return { ok: true, active: rows[0].active };
}

export async function deleteProduct(body) {
  const rows = await remove("products", `id=eq.${id(body.id, "product")}`);
  if (!rows.length) throw new InputError("That product no longer exists");
  return { ok: true };
}

// Move a row one place up or down among its neighbours, then number them 1..n.
async function move(table, rowId, dir, scopeQuery) {
  if (dir !== "up" && dir !== "down") throw new InputError("Choose up or down");
  const rows = await select(table, `select=id,sort_order${scopeQuery}&order=sort_order.asc,id.asc`);
  const i = rows.findIndex((r) => r.id === rowId);
  if (i < 0) throw new InputError("That item no longer exists");
  const j = dir === "up" ? i - 1 : i + 1;
  if (j >= 0 && j < rows.length) [rows[i], rows[j]] = [rows[j], rows[i]];
  await Promise.all(
    rows.map((r, k) =>
      r.sort_order === k + 1 ? null : update(table, `id=eq.${r.id}`, { sort_order: k + 1 })
    )
  );
  return { ok: true };
}

export async function moveProduct(body) {
  const pid = id(body.id, "product");
  const rows = await select("products", `select=category_id&id=eq.${pid}`);
  if (!rows.length) throw new InputError("That product no longer exists");
  const cat = rows[0].category_id;
  return move("products", pid, body.dir, cat === null ? "&category_id=is.null" : `&category_id=eq.${cat}`);
}

export async function saveCategory(body) {
  const c = body.category || {};
  const values = {
    name: text(c.name, "Category name (English)", 60, true),
    name_ar: text(c.name_ar, "Category name (Arabic)", 60),
    active: bool(c.active)
  };
  if (c.id) {
    const rows = await update("categories", `id=eq.${id(c.id, "category")}`, values);
    if (!rows.length) throw new InputError("That category no longer exists");
    return { ok: true, category: rows[0] };
  }
  const last = await select("categories", "select=sort_order&order=sort_order.desc&limit=1");
  values.sort_order = last.length ? last[0].sort_order + 1 : 1;
  const rows = await insert("categories", values);
  return { ok: true, category: rows[0] };
}

export async function moveCategory(body) {
  return move("categories", id(body.id, "category"), body.dir, "");
}

export async function deleteCategory(body) {
  const cid = id(body.id, "category");
  const inside = await select("products", `select=id&category_id=eq.${cid}&limit=1`);
  if (inside.length)
    throw new InputError("Move or delete the products in this category first");
  const rows = await remove("categories", `id=eq.${cid}`);
  if (!rows.length) throw new InputError("That category no longer exists");
  return { ok: true };
}
