import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DB_PATH = process.env.DB_PATH ?? "data/128bpm.db";
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

db.exec(`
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

db.exec(`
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
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn("payments", "registered_by", "TEXT"); // email del integrante del equipo que cargó el pago
addColumn("payments", "note", "TEXT"); // comprobante o detalle
addColumn("payments", "paid_at", "TEXT"); // fecha real del pago (en el local la indica el equipo)
addColumn("payments", "voided_at", "TEXT");
addColumn("payments", "voided_by", "TEXT");
addColumn("payments", "void_reason", "TEXT");
addColumn("bookings", "cancelled_at", "TEXT");
addColumn("bookings", "cancel_reason", "TEXT");
addColumn("bookings", "source", "TEXT NOT NULL DEFAULT 'web'"); // web | local
addColumn("tokens", "booking_id", "TEXT");
// Forma de pago: propias (cuotas de 128BPM en USD, sin interés) | tarjeta (el total al reservar, con
// tarjeta de crédito en las cuotas que ofrezca Mercado Pago; el interés lo paga el viajero).
addColumn("bookings", "payment_mode", "TEXT NOT NULL DEFAULT 'propias'");
addColumn("bookings", "card_installments", "INTEGER"); // cuotas de tarjeta que eligió en Mercado Pago
addColumn("payments", "card_installments", "INTEGER"); // enlaces de pago ("pagar"): la reserva que pagan

// Recordatorios de vencimiento enviados: uno por cuota y tipo (vencimiento | atraso).
db.exec(`
CREATE TABLE IF NOT EXISTS reminders (
  installment_id INTEGER NOT NULL REFERENCES installments(id),
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (installment_id, kind)
);
`);

export const nowIso = () => new Date().toISOString();

export function audit(actor, event, data) {
  db.prepare("INSERT INTO audit (at, actor, event, data) VALUES (?, ?, ?, ?)").run(
    nowIso(),
    actor,
    event,
    data === undefined ? null : JSON.stringify(data),
  );
}

// Ejecuta fn dentro de una transacción. SQLite serializa las escrituras, así que dos
// personas reservando el último lugar no pueden pasar las dos.
export function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

// Lugares ocupados: reservas activas más las que están pagando la cuota 1 dentro de su plazo.
export function seatsTaken(departureId, now = nowIso()) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM bookings
       WHERE departure_id = ?
         AND (status IN ('confirmada', 'completada')
              OR (status = 'pendiente_pago' AND hold_expires_at > ?))`,
    )
    .get(departureId, now);
  return row.n;
}
