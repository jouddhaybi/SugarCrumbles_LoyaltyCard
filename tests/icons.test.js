// Every page has the Sugar Crumbles home-screen icon (iPhone and Android).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const root = new URL("../", import.meta.url).pathname;
const pages = { "index.html": "/", "start.html": "/start", "staff.html": "/staff", "admin.html": "/admin" };

for (const [page, start] of Object.entries(pages)) {
  test(page + " has the home-screen icon and a manifest", () => {
    const html = fs.readFileSync(root + page, "utf8");
    assert.match(html, /<link rel="apple-touch-icon" href="\/images\/icon-180.png" \/>/);
    assert.match(html, /<link rel="icon" type="image\/png" sizes="32x32" href="\/images\/icon-32.png" \/>/);
    const mf = html.match(/<link rel="manifest" href="\/([^"]+)" \/>/)[1];
    const m = JSON.parse(fs.readFileSync(root + mf, "utf8"));
    assert.equal(m.start_url, start);
    assert.ok(m.icons.some((i) => i.sizes === "512x512") && m.icons.some((i) => i.sizes === "192x192"));
    for (const i of m.icons) assert.ok(fs.existsSync(root + i.src.slice(1)), i.src);
    assert.ok(!/data:image\/svg/.test(html), "no emoji favicon left");
  });
}
