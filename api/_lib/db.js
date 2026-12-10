// Server-only access to this business's Supabase database.
// Uses the SECRET key, so this file must only ever run on the server (Vercel).
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY

export class DbError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code; // Postgres code, e.g. P0001 = a message raised on purpose
  }
}

function config() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || "";
  if (!url || !key) throw new DbError("Database is not configured", 500);
  return { url, key };
}

function headers(key, extra = {}) {
  const h = { apikey: key, "Content-Type": "application/json", ...extra };
  // Older "service_role" keys are JWTs and also go in Authorization.
  // New "sb_secret_..." keys must only be sent as apikey.
  if (key.startsWith("eyJ")) h.Authorization = `Bearer ${key}`;
  return h;
}

async function send(path, init) {
  const { url, key } = config();
  const r = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: headers(key, init.headers)
  });
  const text = await r.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!r.ok) {
    const msg = (body && body.message) || `Database error (${r.status})`;
    throw new DbError(msg, r.status, body && body.code);
  }
  return body;
}

// Call a database function, e.g. rpc("check_pin", { p_kind: "owner", p_pin: "1234" })
export function rpc(name, args = {}) {
  return send(`rpc/${name}`, { method: "POST", body: JSON.stringify(args) });
}

// Read rows, e.g. select("settings", "id=eq.1&select=*")
export function select(table, query = "select=*") {
  return send(`${table}?${query}`, { method: "GET" });
}

// Update rows and get them back.
export function update(table, query, values) {
  return send(`${table}?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values)
  });
}

// Add one row and get it back.
export function insert(table, values) {
  return send(table, {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values)
  });
}

// Delete rows and get them back.
export function remove(table, query) {
  return send(`${table}?${query}`, {
    method: "DELETE",
    headers: { Prefer: "return=representation" }
  });
}
