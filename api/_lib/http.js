// Small helpers shared by the server functions.

export const WRONG_PIN_DELAY_MS = 800;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The action name: /api/admin?a=login -> "login"
export function action(req) {
  if (req.query && req.query.a) return String(req.query.a);
  try {
    return new URL(req.url, "http://x").searchParams.get("a") || "";
  } catch {
    return "";
  }
}

export function query(req, name) {
  if (req.query && req.query[name] != null) return String(req.query[name]);
  try {
    return new URL(req.url, "http://x").searchParams.get(name) || "";
  } catch {
    return "";
  }
}

export function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return {};
}

// PINs are 4 to 12 digits.
export function cleanPin(v) {
  const s = String(v ?? "").trim();
  return /^[0-9]{4,12}$/.test(s) ? s : null;
}
