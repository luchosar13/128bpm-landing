import { createClient } from "@libsql/client";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// Base de datos: Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN) o, si no está configurado, un archivo
// SQLite local (DB_PATH). Las dos usan el mismo SQL.
const DB_PATH = process.env.DB_PATH ?? "data/128bpm.db";
const url = process.env.TURSO_DATABASE_URL || `file:${DB_PATH}`;
const isLocal = url.startsWith("file:");
if (isLocal) mkdirSync(dirname(url.slice(5)), { recursive: true });

const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
export const dbLabel = isLocal ? `archivo ${url.slice(5)}` : `Turso ${new URL(url).host}`;

// Las escrituras de este proceso se hacen de a una: así dos personas reservando el último lugar
// no pueden pasar las dos (lo que antes garantizaba BEGIN IMMEDIATE de SQLite). El servidor corre
// en una sola instancia, así que alcanza con ordenarlas acá.
let writeQueue = Promise.resolve();
function serialized(fn) {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => {});
  return run;
}

// Transacción en curso de esta cadena de llamadas (ver tx).
const current = new AsyncLocalStorage();

const toArgs = (args) => args.map((a) => (a === undefined ? null : typeof a === "boolean" ? Number(a) : a));
const toObjects = (rs) => rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));

function execute(sql, args, { write = false } = {}) {
  const t = current.getStore();
  if (t) return t.execute({ sql, args });
  return write ? serialized(() => client.execute({ sql, args })) : client.execute({ sql, args });
}

// Misma forma que node:sqlite (prepare().get/all/run), pero asincrónica: cada llamada lleva await.
export const db = {
  prepare(sql) {
    return {
      get: async (...args) => toObjects(await execute(sql, toArgs(args)))[0],
      all: async (...args) => toObjects(await execute(sql, toArgs(args))),
      run: async (...args) => {
        const rs = await execute(sql, toArgs(args), { write: true });
        return { changes: rs.rowsAffected, lastInsertRowid: rs.lastInsertRowid == null ? undefined : Number(rs.lastInsertRowid) };
      },
    };
  },
  // Varias sentencias juntas (esquema). No se usa dentro de una transacción.
  exec: (sql) => serialized(() => client.executeMultiple(sql)),
  close: () => client.close(),
};

if (isLocal) await client.executeMultiple("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");

await db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  password_hash TEXT,
  created_at TEXT NOT NULL,
  activated_at TEXT
);

-- Estados: pendiente_pago (cupo retenido mientras paga la cuota 1), confirmada, completada,
-- vencida (no pagó a tiempo, el cupo se liberó) y cancelada.
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  email TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  package_id TEXT NOT NULL,
  departure_id TEXT NOT NULL,
  plan_count INTEGER NOT NULL,
  price_usd_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  hold_expires_at TEXT,
  terms_version TEXT NOT NULL,
  terms_accepted_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bookings_departure ON bookings(departure_id, status);
CREATE INDEX IF NOT EXISTS bookings_email ON bookings(email);

-- Estados: impaga, en_proceso (hay un pago iniciado), pagada.
CREATE TABLE IF NOT EXISTS installments (
  id INTEGER PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  number INTEGER NOT NULL,
  amount_usd_cents INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'impaga',
  paid_at TEXT,
  payment_id TEXT,
  UNIQUE (booking_id, number)
);

-- Un intento de cobro de una cuota. El monto en pesos y la cotización quedan fijos al crearlo.
-- Estados: creado, aprobado, rechazado, expirado.
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  installment_id INTEGER NOT NULL REFERENCES installments(id),
  channel TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount TEXT NOT NULL,
  amount_usd_cents INTEGER NOT NULL,
  fx_rate REAL,
  fx_source TEXT,
  fx_updated_at TEXT,
  mp_order_id TEXT UNIQUE,
  checkout_url TEXT,
  status TEXT NOT NULL,
  status_detail TEXT,
  claim_token_hash TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS fx_rates (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  buy REAL NOT NULL,
  sell REAL NOT NULL,
  source_updated_at TEXT,
  fetched_at TEXT NOT NULL
);

-- Registro que no se edita ni se borra: movimientos de dinero y eventos de cuenta.
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  event TEXT NOT NULL,
  data TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'audit es de solo lectura'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'audit es de solo lectura'); END;
`);

await db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`);

// Columnas agregadas después de la primera versión (migración simple: se suman si faltan).
async function addColumn(table, column, type) {
  const cols = (await db.prepare("SELECT name FROM pragma_table_info(?)").all(table)).map((c) => c.name);
  if (!cols.includes(column)) await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
await addColumn("payments", "registered_by", "TEXT"); // email del integrante del equipo que cargó el pago
await addColumn("payments", "note", "TEXT"); // comprobante o detalle
await addColumn("payments", "paid_at", "TEXT"); // fecha real del pago (en el local la indica el equipo)
await addColumn("payments", "voided_at", "TEXT");
await addColumn("payments", "voided_by", "TEXT");
await addColumn("payments", "void_reason", "TEXT");
await addColumn("bookings", "cancelled_at", "TEXT");
await addColumn("bookings", "cancel_reason", "TEXT");
await addColumn("bookings", "source", "TEXT NOT NULL DEFAULT 'web'"); // web | local
await addColumn("tokens", "booking_id", "TEXT");
// Forma de pago: propias (cuotas de 128BPM en USD, sin interés) | tarjeta (el total al reservar, con
// tarjeta de crédito en las cuotas que ofrezca Mercado Pago; el interés lo paga el viajero).
await addColumn("bookings", "payment_mode", "TEXT NOT NULL DEFAULT 'propias'");
await addColumn("bookings", "card_installments", "INTEGER"); // cuotas de tarjeta que eligió en Mercado Pago
await addColumn("payments", "card_installments", "INTEGER"); // enlaces de pago ("pagar"): la reserva que pagan

// Recordatorios de vencimiento enviados: uno por cuota y tipo (vencimiento | atraso).
await db.exec(`
CREATE TABLE IF NOT EXISTS reminders (
  installment_id INTEGER NOT NULL REFERENCES installments(id),
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (installment_id, kind)
);
`);

export const nowIso = () => new Date().toISOString();

export async function audit(actor, event, data) {
  await db.prepare("INSERT INTO audit (at, actor, event, data) VALUES (?, ?, ?, ?)").run(
    nowIso(),
    actor,
    event,
    data === undefined ? null : JSON.stringify(data),
  );
}

// Ejecuta fn (async) dentro de una transacción de escritura. Las transacciones se ordenan de a una
// (ver serialized), así que dos personas reservando el último lugar no pueden pasar las dos.
// Dentro de fn, todas las consultas de db usan la transacción. No anidar tx.
export function tx(fn) {
  if (current.getStore()) throw new Error("tx anidada");
  return serialized(async () => {
    const t = await client.transaction("write");
    try {
      const result = await current.run(t, fn);
      await t.commit();
      return result;
    } catch (err) {
      await t.rollback().catch(() => {});
      throw err;
    } finally {
      t.close();
    }
  });
}

const SEATS_SQL = `SELECT departure_id, COUNT(*) AS n FROM bookings
  WHERE (status IN ('confirmada', 'completada') OR (status = 'pendiente_pago' AND hold_expires_at > ?))`;

// Lugares ocupados: reservas activas más las que están pagando la cuota 1 dentro de su plazo.
export async function seatsTaken(departureId, now = nowIso()) {
  const row = await db.prepare(`${SEATS_SQL} AND departure_id = ?`).get(now, departureId);
  return row?.n ?? 0;
}

// Lo mismo para todas las salidas en una sola consulta: Map salida → lugares ocupados.
export async function seatsTakenAll(now = nowIso()) {
  const rows = await db.prepare(`${SEATS_SQL} GROUP BY departure_id`).all(now);
  return new Map(rows.map((r) => [r.departure_id, r.n]));
}
