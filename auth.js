import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);

let SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
  SECRET = crypto.randomBytes(32).toString("hex");
  console.warn("[auth] Falta SESSION_SECRET: uso uno temporal y las sesiones se pierden al reiniciar.");
}

const SESSION_DAYS = 14;
const IS_HTTPS = (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "").startsWith("https://");

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, saltHex, keyHex] = stored.split("$");
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  const expected = Buffer.from(keyHex, "hex");
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

export const randomToken = () => crypto.randomBytes(32).toString("base64url");
export const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

function sign(value) {
  return crypto.createHmac("sha256", SECRET).update(value).digest("base64url");
}

export function parseCookies(req) {
  const out = {};
  for (const part of (req.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookieOptions(maxAgeMs) {
  return { httpOnly: true, sameSite: "lax", secure: IS_HTTPS, path: "/", maxAge: maxAgeMs };
}

// Viajeros: cookie "sid", 14 días. Equipo: cookie "aid", 12 horas (ver admin.js).
// El valor lleva un prefijo por tipo de cuenta, así una cookie de viajero nunca sirve como de equipo.
export function startSession(res, userId, { cookie = "sid", hours = SESSION_DAYS * 24 } = {}) {
  const ms = hours * 3_600_000;
  const value = `${userId}.${Date.now() + ms}`;
  res.cookie(cookie, `${value}.${sign(`${cookie}:${value}`)}`, cookieOptions(ms));
}

export function endSession(res, cookie = "sid") {
  res.clearCookie(cookie, { path: "/" });
}

export function sessionUserId(req, cookie = "sid") {
  const raw = parseCookies(req)[cookie];
  if (!raw) return null;
  const [uid, exp, sig] = raw.split(".");
  if (!uid || !exp || !sig) return null;
  const expected = sign(`${cookie}:${uid}.${exp}`);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (Number(exp) < Date.now()) return null;
  return Number(uid);
}

// Límite simple de intentos por IP y acción (en memoria; alcanza para un solo servidor).
const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || now > entry.reset) {
    hits.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  entry.count++;
  return entry.count <= max;
}
