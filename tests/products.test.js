// Tests for the Products and Categories actions of the owner dashboard API.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb } from "./fakedb.js";

process.env.SUPABASE_URL = "https://fake.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.SESSION_SECRET = "x".repeat(40);

const { default: handler } = await import("../api/admin.js");
const { cleanProduct } = await import("../api/_lib/products.js");

let fake, cookie;
function call(a, { method = "GET", body, withCookie = true } = {}) {
  const req = { method, query: { a }, body, headers: withCookie && cookie ? { cookie } : {} };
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
const post = (a, body) => call(a, { method: "POST", body });

beforeEach(async () => {
  fake = createFakeDb();
  globalThis.fetch = fake.fetchFake;
  cookie = null;
  const r = await post("login", { pin: "5678" });
  cookie = r.headers["set-cookie"].split(";")[0];
});

test("product actions need the owner to be logged in", async () => {
  cookie = null;
  assert.equal((await call("products")).status, 401);
  for (const a of ["product-save", "product-active", "product-delete", "product-move", "category-save", "category-delete", "category-move"])
    assert.equal((await post(a, { id: 1 })).status, 401, a);
  assert.equal(fake.db.products.length, 3);
});

test("list returns categories and products with flavors and toppings", async () => {
  const r = await call("products");
  assert.equal(r.status, 200);
  assert.equal(r.body.categories.length, 2);
  const crepe = r.body.products.find((p) => p.name === "Crepe");
  assert.deepEqual(crepe.flavors.map((f) => f.name), ["Normal", "Nutella"]);
  assert.equal(crepe.toppings.length, 1);
  const q = fake.db.calls.find((c) => c.path === "products" && c.method === "GET");
  assert.ok(q, "asked the database for products");
});

test("add a new product with flavors and toppings (prices in LBP)", async () => {
  const r = await post("product-save", { product: {
    name: " Pancakes ", name_ar: "بان كيك", category_id: 1, price: "0", active: true,
    image_url: "https://drive.google.com/file/d/abc/view",
    flavors: [{ name: "Nutella", price: "405,000" }, { name: "Pistachio", name_ar: "فستق", price: 405000 }],
    toppings: [{ name: "Banana", price: "45 000" }]
  } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = fake.db.products.find((x) => x.id === r.body.id);
  assert.equal(p.name, "Pancakes");
  assert.equal(p.sort_order, 3, "goes to the end of its category");
  const fl = fake.db.product_flavors.filter((f) => f.product_id === p.id);
  assert.deepEqual(fl.map((f) => [f.name, f.price, f.sort_order]), [["Nutella", 405000, 1], ["Pistachio", 405000, 2]]);
  assert.equal(fake.db.product_toppings.filter((t) => t.product_id === p.id)[0].price, 45000);
  // Sent as one call, so it saves all at once or not at all.
  assert.equal(fake.db.calls.filter((c) => c.path === "rpc/save_product").length, 1);
});

test("edit keeps, changes, reorders and removes flavors", async () => {
  const r = await post("product-save", { product: {
    id: 1, name: "Crepe", category_id: 1, price: 0,
    flavors: [{ id: 2, name: "Nutella", price: 380000 }, { name: "Lotus", price: 380000, active: false }],
    toppings: []
  } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fl = fake.db.product_flavors.filter((f) => f.product_id === 1);
  assert.deepEqual(fl.map((f) => [f.name, f.price, f.sort_order, f.active]),
    [["Nutella", 380000, 1, true], ["Lotus", 380000, 2, false]]);
  assert.equal(fake.db.product_toppings.filter((t) => t.product_id === 1).length, 0);
});

test("bad product input is refused with a clear message", () => {
  const bad = [
    [{ name: "" }, /Name \(English\) is required/],
    [{ name: "x", category_id: 1, price: "-5" }, /can't be negative/],
    [{ name: "x", category_id: 1, price: "abc" }, /must be a number/],
    [{ name: "x".repeat(81), category_id: 1 }, /too long/],
    [{ name: "x", category_id: 1, image_url: "javascript:alert(1)" }, /https/],
    [{ name: "x", category_id: 1, flavors: [{ name: "" }] }, /Flavors 1: name \(English\) is required/],
    [{ name: "x", category_id: 1, toppings: [{ name: "t", price: -1 }] }, /Toppings 1: price can't be negative/],
    [{ name: "x", category_id: 1, flavors: "nope" }, /must be a list/],
    [{ name: "x", category_id: "abc" }, /Unknown category/],
    [{ name: "x" }, /Choose a category/],
    [{ name: "x", category_id: "" }, /Choose a category/]
  ];
  for (const [p, re] of bad) assert.throws(() => cleanProduct(p), re, JSON.stringify(p));
});

test("database messages reach the owner as readable errors", async () => {
  const r = await post("product-save", { product: { id: 1, name: "Crepe", category_id: 1, flavors: [{ id: 999, name: "Ghost" }] } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "A flavor does not belong to this product");
});

test("price with no flavors and empty price saves as 0", async () => {
  const r = await post("product-save", { product: { name: "Water", category_id: 2, price: "" } });
  assert.equal(r.status, 200);
  assert.equal(fake.db.products.find((p) => p.id === r.body.id).price, 0);
});

test("turn a product off and on", async () => {
  let r = await post("product-active", { id: 2, active: false });
  assert.equal(r.status, 200);
  assert.equal(fake.db.products.find((p) => p.id === 2).active, false);
  assert.equal(fake.db.products.length, 3, "hidden products are kept");
  r = await post("product-active", { id: 2, active: true });
  assert.equal(fake.db.products.find((p) => p.id === 2).active, true);
  assert.equal((await post("product-active", { id: 999, active: true })).status, 400);
});

test("delete a product removes its flavors and toppings", async () => {
  const r = await post("product-delete", { id: 1 });
  assert.equal(r.status, 200);
  assert.equal(fake.db.products.some((p) => p.id === 1), false);
  assert.equal(fake.db.product_flavors.length, 0);
  assert.equal((await post("product-delete", { id: 1 })).status, 400);
  assert.equal((await post("product-delete", { id: "1; drop table" })).status, 400);
});

test("move products up and down within their category", async () => {
  await post("product-move", { id: 2, dir: "up" });
  const order = () => fake.db.products.filter((p) => p.category_id === 1).sort((a, b) => a.sort_order - b.sort_order).map((p) => p.name);
  assert.deepEqual(order(), ["Waffle", "Crepe"]);
  await post("product-move", { id: 2, dir: "up" }); // already first: no change
  assert.deepEqual(order(), ["Waffle", "Crepe"]);
  await post("product-move", { id: 2, dir: "down" });
  assert.deepEqual(order(), ["Crepe", "Waffle"]);
  assert.equal(fake.db.products.find((p) => p.id === 3).sort_order, 1, "other categories untouched");
  assert.equal((await post("product-move", { id: 2, dir: "sideways" })).status, 400);
});

test("categories: add, rename, hide, move", async () => {
  let r = await post("category-save", { category: { name: " Milkshakes ", name_ar: "ميلك شيك" } });
  assert.equal(r.status, 200);
  const id = r.body.category.id;
  assert.equal(r.body.category.name, "Milkshakes");
  assert.equal(r.body.category.sort_order, 3);
  r = await post("category-save", { category: { id, name: "Shakes", name_ar: "", active: false } });
  assert.equal(fake.db.categories.find((c) => c.id === id).name, "Shakes");
  assert.equal(fake.db.categories.find((c) => c.id === id).active, false);
  await post("category-move", { id, dir: "up" });
  const order = fake.db.categories.slice().sort((a, b) => a.sort_order - b.sort_order).map((c) => c.name);
  assert.deepEqual(order, ["Sweets", "Shakes", "Drinks"]);
  assert.equal((await post("category-save", { category: { name: "" } })).status, 400);
});

test("a category can only be deleted when empty", async () => {
  let r = await post("category-delete", { id: 2 });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Move or delete the products/);
  await post("product-delete", { id: 3 });
  r = await post("category-delete", { id: 2 });
  assert.equal(r.status, 200);
  assert.equal(fake.db.categories.some((c) => c.id === 2), false);
});

test("a product can't be saved without a category", async () => {
  const r = await post("product-save", { product: { name: "Lost", price: 1000 } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "Choose a category");
  assert.equal(fake.db.products.some((p) => p.name === "Lost"), false);
  assert.equal(fake.db.calls.filter((c) => c.path === "rpc/save_product").length, 0, "stopped before the database");
});
