// Panel del equipo 128BPM: reservas, pagos en el local, anulaciones, cancelaciones, alertas y reportes.
import crypto from "node:crypto";
import { getPackages, PLAN_OPTIONS, findDeparture } from "./catalog.js";
import { registerCatalogAdmin } from "./catalog-admin.js";
import { buildSchedule, payDeadline, todayAR } from "./plan.js";
import { db, tx, audit, nowIso, seatsTaken, seatsTakenAll } from "./db.js";
import { getUsdRate, usdCentsToArs } from "./fx.js";
import { verifyPassword, startSession, endSession, sessionUserId, rateLimit } from "./auth.js";
import { sendMail } from "./mail.js";
import {
  usd,
  packageInfo,
  TERMS_VERSION,
  settleInstallment,
  notifyPayment,
  sendAccessEmail,
  CHANNEL_LABEL,
  LATE_DAYS,
  planLabel,
} from "./domain.js";

const ADMIN_COOKIE = "aid";
const ADMIN_SESSION_HOURS = 12;
const MANUAL_CHANNELS = ["efectivo", "transferencia"];
const NAME_RE = /^[\p{L}][\p{L}' -]{0,59}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9][0-9 ()-]{7,24}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    Object.assign(this, { status, extra });
  }
}

function addDays(iso, days) {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/* ---------------- Consultas ---------------- */

// Reservas con lo pagado y el próximo vencimiento.
async function bookingRows(where = "1=1", params = []) {
  const lateBefore = addDays(todayAR(), -LATE_DAYS);
  return (await db
    .prepare(
      `SELECT b.*,
              COALESCE(SUM(CASE WHEN i.status = 'pagada' THEN i.amount_usd_cents END), 0) AS paid_cents,
              COUNT(CASE WHEN i.status = 'pagada' THEN 1 END) AS paid_count,
              MIN(CASE WHEN i.status != 'pagada' THEN i.due_date END) AS next_due,
              MAX(CASE WHEN i.status != 'pagada' AND i.due_date < ? THEN 1 ELSE 0 END) AS late
       FROM bookings b LEFT JOIN installments i ON i.booking_id = b.id
       WHERE ${where}
       GROUP BY b.id
       ORDER BY b.created_at DESC`,
    )
    .all(lateBefore, ...params))
    .map((b) => {
      const info = packageInfo(b.package_id, b.departure_id);
      const holdActive = b.status === "pendiente_pago" && b.hold_expires_at > nowIso();
      return {
        id: b.id,
        status: b.status,
        late: b.status === "confirmada" && b.late === 1,
        holdActive,
        source: b.source,
        firstName: b.first_name,
        lastName: b.last_name,
        email: b.email,
        phone: b.phone,
        packageId: b.package_id,
        packageName: info.packageName,
        departureId: b.departure_id,
        departureDate: info.departureDate,
        planCount: b.plan_count,
        paymentMode: b.payment_mode,
        planLabel: planLabel(b),
        priceUsd: usd(b.price_usd_cents),
        paidUsd: usd(b.paid_cents),
        paidCount: b.paid_count,
        nextDue: b.status === "confirmada" ? b.next_due : null,
        createdAt: b.created_at,
      };
    });
}

async function bookingDetail(id) {
  const [b] = await bookingRows("b.id = ?", [id]);
  if (!b) return null;
  const raw = await db.prepare("SELECT * FROM bookings WHERE id = ?").get(id);
  const user = raw.user_id ? await db.prepare("SELECT email, password_hash, activated_at FROM users WHERE id = ?").get(raw.user_id) : null;
  const installments = (await db
    .prepare("SELECT * FROM installments WHERE booking_id = ? ORDER BY number")
    .all(id))
    .map((i) => ({ id: i.id, number: i.number, usd: usd(i.amount_usd_cents), dueDate: i.due_date, status: i.status, paidAt: i.paid_at, paymentId: i.payment_id }));
  const payments = (await db
    .prepare(
      `SELECT p.*, i.number AS cuota FROM payments p JOIN installments i ON i.id = p.installment_id
       WHERE p.booking_id = ? AND p.status IN ('aprobado', 'anulado', 'creado') ORDER BY COALESCE(p.paid_at, p.created_at)`,
    )
    .all(id))
    .map((p) => ({
      id: p.id,
      cuota: p.cuota,
      channel: p.channel,
      channelLabel: CHANNEL_LABEL[p.channel] ?? p.channel,
      currency: p.currency,
      amount: Number(p.amount),
      usd: usd(p.amount_usd_cents),
      fx: p.fx_rate,
      fxSource: p.fx_source,
      status: p.status,
      mpOrderId: p.mp_order_id,
      registeredBy: p.registered_by,
      note: p.note,
      createdAt: p.created_at,
      processedAt: p.processed_at,
      paidAt: p.paid_at,
      voidedAt: p.voided_at,
      voidedBy: p.voided_by,
      voidReason: p.void_reason,
      expired: p.status === "creado" && p.expires_at < nowIso(),
    }));
  const history = (await db
    .prepare("SELECT at, actor, event, data FROM audit WHERE json_extract(data, '$.bookingId') = ? ORDER BY id")
    .all(id))
    .map((h) => ({ ...h, data: h.data ? JSON.parse(h.data) : null }));
  return {
    ...b,
    returnDate: packageInfo(raw.package_id, raw.departure_id).returnDate,
    payBy: b.departureDate ? payDeadline(b.departureDate) : null,
    termsVersion: raw.terms_version,
    termsAcceptedAt: raw.terms_accepted_at,
    cancelledAt: raw.cancelled_at,
    cancelReason: raw.cancel_reason,
    account: user ? { exists: true, hasPassword: !!user.password_hash, activatedAt: user.activated_at } : { exists: false },
    installments,
    payments,
    history,
  };
}

/* ---------------- Pagos manuales ---------------- */

// Valida los datos de un pago en el local o por transferencia y calcula el monto (sin escribir nada).
function parseManualPayment(body, rate) {
  const medio = String(body?.medio ?? "");
  const moneda = String(body?.moneda ?? "");
  const fecha = String(body?.fecha ?? "");
  const nota = String(body?.nota ?? "").trim().slice(0, 200);
  if (!MANUAL_CHANNELS.includes(medio)) throw new HttpError(400, "Elegí el medio: efectivo o transferencia.");
  if (!["ARS", "USD"].includes(moneda)) throw new HttpError(400, "Elegí la moneda: pesos o dólares.");
  if (!DATE_RE.test(fecha) || fecha > todayAR()) throw new HttpError(400, "La fecha del pago no puede ser futura.");
  let fx = null;
  if (moneda === "ARS") {
    fx = Number(body?.cotizacion);
    if (!Number.isFinite(fx) || fx <= 0) throw new HttpError(400, "Ingresá la cotización usada.");
    // Freno a errores de tipeo: la cotización tiene que estar cerca del BNA actual.
    if (rate && (fx < rate.sell * 0.7 || fx > rate.sell * 1.3))
      throw new HttpError(400, `La cotización ${fx} está muy lejos del BNA actual ($${rate.sell}). Revisala.`);
  }
  return { medio, moneda, fecha, nota, fx };
}

// Registra el pago de la próxima cuota impaga (las cuotas se pagan en orden, P-54).
// Se llama DENTRO de una transacción.
async function registerManualPaymentTx({ bookingId, admin, input }) {
  const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").get(bookingId);
  if (!booking) throw new HttpError(404, "Reserva no encontrada.");
  if (booking.status === "cancelada") throw new HttpError(409, "La reserva está cancelada.");
  if (booking.status === "completada") throw new HttpError(409, "La reserva ya está paga.");
  const inst = await db
    .prepare("SELECT * FROM installments WHERE booking_id = ? AND status != 'pagada' ORDER BY number LIMIT 1")
    .get(bookingId);
  if (!inst) throw new HttpError(409, "No hay cuotas pendientes.");

  const amount =
    input.moneda === "USD" ? (inst.amount_usd_cents / 100).toFixed(2) : usdCentsToArs(inst.amount_usd_cents, input.fx).toFixed(2);
  const paymentId = `man_${crypto.randomUUID()}`;
  const now = nowIso();
  await db.prepare(
    `INSERT INTO payments (id, booking_id, installment_id, channel, currency, amount, amount_usd_cents, fx_rate, fx_source,
       status, registered_by, note, created_at, processed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'aprobado', ?, ?, ?, ?)`,
  ).run(
    paymentId, bookingId, inst.id, input.medio, input.moneda, amount, inst.amount_usd_cents,
    input.fx, input.fx ? "Cargada por el equipo" : null, admin.email, input.nota || null, now, now,
  );
  if (booking.status === "confirmada" && await db.prepare("SELECT 1 FROM payments WHERE installment_id = ? AND status = 'creado' AND channel = 'mercadopago' AND expires_at > ?").get(inst.id, now)) {
    await audit(`equipo:${admin.email}`, "alerta_pago_mp_abierto", { bookingId, cuota: inst.number, paymentId });
  }
  const settled = await settleInstallment({ paymentId, installmentId: inst.id, paidAt: new Date(`${input.fecha}T12:00:00-03:00`).toISOString() });
  await audit(`equipo:${admin.email}`, "pago_manual_registrado", {
    bookingId,
    paymentId,
    cuota: inst.number,
    medio: input.medio,
    moneda: input.moneda,
    monto: amount,
    fx: input.fx,
    fecha: input.fecha,
  });
  return { ...settled, payment: await db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId) };
}

/* ---------------- CSV ---------------- */

function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmulas al abrir en Excel
  return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
const csv = (rows) => "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
const num = (n) => (n == null ? "" : String(n).replace(".", ","));

/* ---------------- Rutas ---------------- */

export function registerAdmin(app) {
  const ip = (req) => req.ip ?? "?";

  async function requireAdmin(req, res) {
    const id = sessionUserId(req, ADMIN_COOKIE);
    const admin = id && await db.prepare("SELECT * FROM admins WHERE id = ? AND active = 1").get(id);
    if (!admin) {
      res.status(401).json({ error: "Iniciá sesión." });
      return null;
    }
    return admin;
  }

  // Envuelve una ruta del panel: exige sesión del equipo y traduce los HttpError.
  const route = (fn) => async (req, res) => {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    try {
      await fn(req, res, admin);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
      throw err;
    }
  };

  app.post("/api/admin/login", async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!rateLimit(`admin-login:${ip(req)}`, 8, 900_000))
      return res.status(429).json({ error: "Demasiados intentos. Esperá 15 minutos." });
    const admin = await db.prepare("SELECT * FROM admins WHERE email = ? AND active = 1").get(email);
    if (!admin || !(await verifyPassword(String(req.body?.password ?? ""), admin.password_hash))) {
      await audit("sistema", "login_equipo_fallido", { email, ip: ip(req) });
      return res.status(401).json({ error: "Email o contraseña incorrectos." });
    }
    startSession(res, admin.id, { cookie: ADMIN_COOKIE, hours: ADMIN_SESSION_HOURS });
    await audit(`equipo:${admin.email}`, "login_equipo", { ip: ip(req) });
    res.json({ ok: true });
  });

  app.post("/api/admin/logout", (_req, res) => {
    endSession(res, ADMIN_COOKIE);
    res.json({ ok: true });
  });

  registerCatalogAdmin(app, { route, HttpError });

  app.get("/api/admin/me", route(async (_req, res, admin) => res.json({ name: admin.name, email: admin.email })));

  // Ocupación por salida, reservas con atraso, cobrado del mes y alertas recientes.
  app.get(
    "/api/admin/resumen",
    route(async (_req, res) => {
      let rate = null;
      try {
        rate = await getUsdRate();
      } catch {}
      const now = nowIso();
      const taken = await seatsTakenAll(now);
      const countRows = await db
        .prepare(
          `SELECT departure_id, SUM(status = 'confirmada') AS confirmadas, SUM(status = 'completada') AS completadas,
                  SUM(status = 'pendiente_pago' AND hold_expires_at > ?) AS pagando
           FROM bookings GROUP BY departure_id`,
        )
        .all(now);
      const countsByDep = new Map(countRows.map((c) => [c.departure_id, c]));
      const departures = getPackages().flatMap((pkg) =>
        pkg.departures.map((dep) => {
          const counts = countsByDep.get(dep.id) ?? {};
          return {
            id: dep.id,
            packageName: pkg.name,
            date: dep.date,
            published: dep.published && pkg.published,
            seats: dep.seats,
            taken: taken.get(dep.id) ?? 0,
            confirmed: counts.confirmadas ?? 0,
            completed: counts.completadas ?? 0,
            paying: counts.pagando ?? 0,
          };
        }),
      );
      const monthStart = `${todayAR().slice(0, 7)}-01`;
      const collected = await db
        .prepare(
          `SELECT currency, channel, SUM(CAST(amount AS REAL)) AS total, SUM(amount_usd_cents) AS usd_cents, COUNT(*) AS n
           FROM payments WHERE status = 'aprobado' AND processed_at >= ? GROUP BY currency, channel`,
        )
        .all(new Date(`${monthStart}T00:00:00-03:00`).toISOString());
      const late = (await bookingRows("b.status = 'confirmada'")).filter((b) => b.late);
      const alerts = (
        await db
          .prepare("SELECT COUNT(*) AS n FROM audit WHERE (event LIKE 'alerta_%' OR event LIKE 'fx_%') AND at > ?")
          .get(new Date(Date.now() - 7 * 86_400_000).toISOString())
      ).n;
      res.json({
        rate: rate && { sell: rate.sell, source: rate.source, updatedAt: rate.sourceUpdatedAt },
        departures,
        collected: collected.map((c) => ({ currency: c.currency, channel: CHANNEL_LABEL[c.channel] ?? c.channel, total: c.total, usd: usd(c.usd_cents), count: c.n })),
        late,
        alertsLast7Days: alerts,
      });
    }),
  );

  // Catálogo para el formulario de reserva en el local.
  app.get(
    "/api/admin/catalogo",
    route(async (_req, res) => {
      const today = todayAR();
      const taken = await seatsTakenAll();
      res.json(
        getPackages().map((pkg) => ({
          id: pkg.id,
          name: pkg.name,
          priceUsd: pkg.priceUsd,
          published: pkg.published,
          departures: pkg.departures.filter((dep) => dep.date > today).map((dep) => ({
            id: dep.id,
            date: dep.date,
            published: dep.published,
            seatsLeft: Math.max(0, dep.seats - (taken.get(dep.id) ?? 0)),
            plans: PLAN_OPTIONS.filter((n) => buildSchedule(pkg.priceUsd, n, dep.date, today)),
          })),
        })),
      );
    }),
  );

  app.get(
    "/api/admin/reservas",
    route(async (req, res) => {
      const { estado = "activas", salida = "", q = "" } = req.query;
      const where = [];
      const params = [];
      if (estado === "activas") {
        where.push("(b.status IN ('confirmada', 'completada') OR (b.status = 'pendiente_pago' AND b.hold_expires_at > ?))");
        params.push(nowIso());
      } else if (estado === "atraso") {
        where.push("b.status = 'confirmada'");
      } else if (["pendiente_pago", "confirmada", "completada", "cancelada", "vencida"].includes(estado)) {
        where.push("b.status = ?");
        params.push(estado);
      }
      if (salida) {
        where.push("b.departure_id = ?");
        params.push(String(salida));
      }
      const term = String(q).trim().toLowerCase();
      if (term) {
        where.push("(lower(b.id) LIKE ? OR lower(b.email) LIKE ? OR lower(b.first_name || ' ' || b.last_name) LIKE ? OR b.phone LIKE ?)");
        params.push(...Array(4).fill(`%${term}%`));
      }
      let rows = await bookingRows(where.join(" AND ") || "1=1", params);
      if (estado === "atraso") rows = rows.filter((b) => b.late);
      res.json(rows);
    }),
  );

  app.get(
    "/api/admin/reservas/:id",
    route(async (req, res) => {
      const detail = await bookingDetail(String(req.params.id));
      if (!detail) throw new HttpError(404, "Reserva no encontrada.");
      res.json(detail);
    }),
  );

  // CU-14: pago en efectivo en el local o por transferencia, sobre la próxima cuota impaga.
  app.post(
    "/api/admin/reservas/:id/pagos",
    route(async (req, res, admin) => {
      let rate = null;
      try {
        rate = await getUsdRate();
      } catch {}
      const input = parseManualPayment(req.body, rate);
      const result = await tx(async () => await registerManualPaymentTx({ bookingId: String(req.params.id), admin, input }));
      await notifyPayment(result);
      res.json(await bookingDetail(result.booking.id));
    }),
  );

  // Un pago manual cargado por error se anula con motivo; no se borra (RN-22).
  app.post(
    "/api/admin/pagos/:id/anular",
    route(async (req, res, admin) => {
      const motivo = String(req.body?.motivo ?? "").trim();
      if (motivo.length < 5) throw new HttpError(400, "Escribí el motivo de la anulación.");
      const bookingId = await tx(async () => {
        const p = await db.prepare("SELECT * FROM payments WHERE id = ?").get(String(req.params.id));
        if (!p) throw new HttpError(404, "Pago no encontrado.");
        if (!MANUAL_CHANNELS.includes(p.channel))
          throw new HttpError(409, "Los pagos de Mercado Pago no se anulan acá: se devuelven desde Mercado Pago.");
        if (p.status !== "aprobado") throw new HttpError(409, "El pago ya está anulado.");
        await db.prepare("UPDATE payments SET status = 'anulado', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?").run(
          nowIso(), admin.email, motivo, p.id,
        );
        await db.prepare("UPDATE installments SET status = 'impaga', paid_at = NULL, payment_id = NULL WHERE payment_id = ?").run(p.id);
        await db.prepare("UPDATE bookings SET status = 'confirmada' WHERE id = ? AND status = 'completada'").run(p.booking_id);
        await audit(`equipo:${admin.email}`, "pago_anulado", { bookingId: p.booking_id, paymentId: p.id, motivo, monto: p.amount, moneda: p.currency });
        return p.booking_id;
      });
      res.json(await bookingDetail(bookingId));
    }),
  );

  // CU-15: cancelar una reserva libera el lugar. Los reintegros se hacen por fuera (RN-27).
  app.post(
    "/api/admin/reservas/:id/cancelar",
    route(async (req, res, admin) => {
      const motivo = String(req.body?.motivo ?? "").trim();
      if (motivo.length < 5) throw new HttpError(400, "Escribí el motivo de la cancelación.");
      const booking = await tx(async () => {
        const b = await db.prepare("SELECT * FROM bookings WHERE id = ?").get(String(req.params.id));
        if (!b) throw new HttpError(404, "Reserva no encontrada.");
        if (["cancelada", "vencida"].includes(b.status)) throw new HttpError(409, "La reserva ya no está activa.");
        await db.prepare("UPDATE bookings SET status = 'cancelada', cancelled_at = ?, cancel_reason = ?, hold_expires_at = NULL WHERE id = ?").run(
          nowIso(), motivo, b.id,
        );
        await audit(`equipo:${admin.email}`, "reserva_cancelada", { bookingId: b.id, motivo, estadoAnterior: b.status });
        return b;
      });
      const info = packageInfo(booking.package_id, booking.departure_id);
      await sendMail({
        to: booking.email,
        subject: `Reserva ${booking.id} cancelada`,
        text: `Hola ${booking.first_name}:\n\nTu reserva ${booking.id} (${info.packageName}, salida ${info.departureDate}) fue cancelada.\nMotivo: ${motivo}\n\nSi corresponde un reintegro, el equipo te contacta por WhatsApp según la Política de Cancelación.\n\n128BPM Trips`,
      });
      res.json(await bookingDetail(booking.id));
    }),
  );

  app.post(
    "/api/admin/reservas/:id/reenviar-acceso",
    route(async (req, res, admin) => {
      const b = await db.prepare("SELECT user_id FROM bookings WHERE id = ?").get(String(req.params.id));
      const user = b?.user_id && await db.prepare("SELECT * FROM users WHERE id = ?").get(b.user_id);
      if (!user) throw new HttpError(409, "La cuenta se crea con el primer pago aprobado.");
      await sendAccessEmail(user);
      await audit(`equipo:${admin.email}`, "acceso_reenviado", { bookingId: String(req.params.id), userId: user.id });
      res.json({ ok: true });
    }),
  );

  // CU-16: venta en el local. Crea la reserva y registra la cuota 1 en el mismo paso.
  app.post(
    "/api/admin/reservas",
    route(async (req, res, admin) => {
      const b = req.body ?? {};
      const fields = {};
      const nombre = String(b.nombre ?? "").trim();
      const apellido = String(b.apellido ?? "").trim();
      const email = String(b.email ?? "").trim().toLowerCase();
      const telefono = String(b.telefono ?? "").trim();
      const cuotas = Number(b.cuotas);
      if (!NAME_RE.test(nombre)) fields.nombre = "Revisá el nombre.";
      if (!NAME_RE.test(apellido)) fields.apellido = "Revisá el apellido.";
      if (!EMAIL_RE.test(email)) fields.email = "Revisá el email.";
      if (!PHONE_RE.test(telefono)) fields.telefono = "Con código de país.";
      if (!PLAN_OPTIONS.includes(cuotas)) fields.cuotas = "Elegí un plan.";
      const found = findDeparture(String(b.salida ?? ""));
      if (!found) fields.salida = "Elegí una salida.";
      if (b.terms !== true) fields.terms = "El viajero tiene que aceptar los términos.";
      if (Object.keys(fields).length) throw new HttpError(400, "Revisá los datos marcados.", { fields });

      const { pkg, dep } = found;
      const schedule = buildSchedule(pkg.priceUsd, cuotas, dep.date);
      if (!schedule) throw new HttpError(400, `Con ${cuotas} cuotas no llega antes del ${payDeadline(dep.date)}.`, { fields: { cuotas: "No entra en el plazo." } });
      let rate = null;
      try {
        rate = await getUsdRate();
      } catch {}
      const input = parseManualPayment(b.pago, rate);

      const result = await tx(async () => {
        if (await db.prepare("SELECT 1 FROM bookings WHERE email = ? AND package_id = ? AND status IN ('confirmada', 'completada')").get(email, pkg.id))
          throw new HttpError(409, "Ese email ya tiene una reserva activa de este paquete.");
        if ((await seatsTaken(dep.id)) >= dep.seats) throw new HttpError(409, "La salida no tiene lugares.");
        const id = `R-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const now = nowIso();
        await db.prepare(
          `INSERT INTO bookings (id, email, first_name, last_name, phone, package_id, departure_id, plan_count, price_usd_cents,
             status, hold_expires_at, terms_version, terms_accepted_at, created_at, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente_pago', NULL, ?, ?, ?, 'local')`,
        ).run(id, email, nombre, apellido, telefono, pkg.id, dep.id, cuotas, Math.round(pkg.priceUsd * 100), TERMS_VERSION, now, now);
        const ins = db.prepare("INSERT INTO installments (booking_id, number, amount_usd_cents, due_date) VALUES (?, ?, ?, ?)");
        for (const s of schedule) await ins.run(id, s.number, s.amountUsdCents, s.dueDate);
        await audit(`equipo:${admin.email}`, "reserva_creada_en_local", { bookingId: id, email, departure: dep.id, cuotas });
        return await registerManualPaymentTx({ bookingId: id, admin, input });
      });
      await notifyPayment(result);
      res.json(await bookingDetail(result.booking.id));
    }),
  );

  app.get(
    "/api/admin/alertas",
    route(async (_req, res) => {
      const rows = (await db
        .prepare("SELECT id, at, actor, event, data FROM audit WHERE event LIKE 'alerta_%' OR event LIKE 'fx_%' ORDER BY id DESC LIMIT 200")
        .all())
        .map((r) => ({ ...r, data: r.data ? JSON.parse(r.data) : null }));
      res.json(rows);
    }),
  );

  // CU-17: reportes en CSV (se abren en Excel). La descarga queda registrada porque tiene datos personales.
  app.get(
    "/api/admin/export",
    route(async (req, res, admin) => {
      const tipo = req.query.tipo === "cobranzas" ? "cobranzas" : "pasajeros";
      const salida = String(req.query.salida ?? "");
      let content;
      if (tipo === "pasajeros") {
        const rows = await bookingRows(
          salida ? "b.departure_id = ? AND b.status IN ('confirmada', 'completada')" : "b.status IN ('confirmada', 'completada')",
          salida ? [salida] : [],
        );
        content = csv([
          ["Reserva", "Estado", "Atraso", "Origen", "Nombre", "Apellido", "Email", "Teléfono", "Paquete", "Salida", "Plan", "Precio USD", "Pagado USD", "Saldo USD", "Cuotas pagas", "Próximo vencimiento", "Creada"],
          ...rows.map((b) => [
            b.id, b.status, b.late ? "Sí" : "", b.source, b.firstName, b.lastName, b.email, b.phone, b.packageName, b.departureDate,
            b.planLabel, num(b.priceUsd), num(b.paidUsd), num(Math.round((b.priceUsd - b.paidUsd) * 100) / 100), b.paidCount,
            b.nextDue ?? "", b.createdAt.slice(0, 10),
          ]),
        ]);
      } else {
        const rows = await db
          .prepare(
            `SELECT p.*, i.number AS cuota, b.first_name, b.last_name, b.email, b.package_id, b.departure_id
             FROM payments p JOIN installments i ON i.id = p.installment_id JOIN bookings b ON b.id = p.booking_id
             WHERE p.status IN ('aprobado', 'anulado') ${salida ? "AND b.departure_id = ?" : ""}
             ORDER BY COALESCE(p.paid_at, p.processed_at)`,
          )
          .all(...(salida ? [salida] : []));
        content = csv([
          ["Fecha", "Reserva", "Viajero", "Email", "Paquete", "Salida", "Cuota", "Medio", "Moneda", "Monto", "Cotización", "Equivale USD", "Estado", "Cargó", "Nota / motivo de anulación", "Id"],
          ...rows.map((p) => {
            const info = packageInfo(p.package_id, p.departure_id);
            return [
              (p.paid_at ?? p.processed_at ?? p.created_at).slice(0, 10), p.booking_id, `${p.first_name} ${p.last_name}`, p.email,
              info.packageName, info.departureDate, p.cuota, CHANNEL_LABEL[p.channel] ?? p.channel, p.currency, num(Number(p.amount)),
              num(p.fx_rate), num(usd(p.amount_usd_cents)), p.status, p.registered_by ?? "Mercado Pago", p.void_reason ?? p.note ?? "", p.id,
            ];
          }),
        ]);
      }
      await audit(`equipo:${admin.email}`, "reporte_descargado", { tipo, salida: salida || "todas" });
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="128bpm-${tipo}-${todayAR()}.csv"`);
      res.send(content);
    }),
  );
}
