// Signed login cookie for the owner dashboard.
// Env: SESSION_SECRET (long random text, different for every business)
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

export const COOKIE = "owner_session";
export const STAFF_COOKIE = "staff_session";
export const HOURS = 12; // owner login
export const STAFF_HOURS = 24 * 30; // the shop phone stays logged in until the staff PIN changes

function secret() {
  const s = process.env.SESSION_SECRET || "";
  if (s.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  return s;
}

const b64 = (s) => Buffer.from(s).toString("base64url");
const sign = (data) =>
  createHmac("sha256", secret()).update(data).digest("base64url");

// A short fingerprint of the current PIN hash. When the PIN changes,
// the fingerprint changes and every old login stops working.
export function pinVersion(pinHash) {
  return createHash("sha256")
    .update(String(pinHash || ""))
    .digest("base64url")
    .slice(0, 16);
}

export function makeToken(role, pinVer, now = Date.now(), hours = HOURS) {
  const data = b64(
    JSON.stringify({ role, v: pinVer, exp: now + hours * 3600 * 1000 })
  );
  return `${data}.${sign(data)}`;
}

// Returns the payload if the token is genuine and not expired, else null.
export function readToken(token, now = Date.now()) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const want = Buffer.from(sign(data));
  const got = Buffer.from(sig || "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(data, "base64url").toString());
  } catch {
    return null;
  }
  if (!p || typeof p.exp !== "number" || p.exp < now) return null;
  return p;
}

export function getCookie(req, name) {
  const raw = (req.headers && req.headers.cookie) || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > -1 && part.slice(0, i).trim() === name)
      return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function loginCookie(token, name = COOKIE, hours = HOURS) {
  return `${name}=${encodeURIComponent(token)}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${hours * 3600}`;
}

export function logoutCookie(name = COOKIE) {
  return `${name}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}
