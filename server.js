import express from "express";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getPackages, PLAN_OPTIONS, findDeparture } from "./catalog.js";
import { buildSchedule, payDeadline, todayAR } from "./plan.js";
import { db, tx, audit, nowIso, seatsTaken, seatsTakenAll, dbLabel } from "./db.js";
import { getUsdRate, usdCentsToArs } from "./fx.js";
import {
  hashPassword,
  verifyPassword,
  randomToken,
  hashToken,
  parseCookies,
  cookieOptions,
  startSession,
  endSession,
  sessionUserId,
  rateLimit,
} from "./auth.js";
import { sendMail } from "./mail.js";
import {
  usd,
  fmtUsd,
  packageInfo,
  settleInstallment,
  notifyPayment,
  sendAccessEmail,
  bookingFromPayLink,
  planLabel,
  TERMS_VERSION,
} from "./domain.js";
import { sendDueReminders } from "./reminders.js";
import { registerAdmin } from "./admin.js";
import { VARIANTES, renderVariante } from "./variantes.js";

const { MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET, PORT = "3000" } = process.env;
// En Render, si no se define PUBLIC_BASE_URL, se usa la URL .onrender.com del servicio.
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";

if (!MP_ACCESS_TOKEN) {
  console.error("Falta MP_ACCESS_TOKEN. Copiá .env.example a .env y completalo.");
  process.exit(1);
}

// MP_API_URL solo se cambia para pruebas automáticas contra un Mercado Pago simulado.
const MP_API = process.env.MP_API_URL ?? "https://api.mercadopago.com";
// Tiempo que vale el monto en pesos de una cuota y que se retiene el cupo mientras se paga la cuota 1.
const PAYMENT_WINDOW_MIN = Number(process.env.PAYMENT_WINDOW_MINUTES ?? 30);

// Cuotas propias: cada cuota se cobra en 1 pago, sin cuotas de tarjeta, sin financiación ni recargo.
// Medios: crédito, débito y prepagas en 1 pago, dinero en cuenta y transferencia.
const ALLOWED_TYPES = ["credit_card", "debit_card", "prepaid_card", "bank_transfer", "account_money"];
// Tarjeta en cuotas: el total al reservar, solo con tarjeta de crédito, en las cuotas que ofrezca
// Mercado Pago para esa tarjeta (hasta este máximo). El interés lo paga el viajero.
const CARD_TYPES = ["credit_card"];
const CARD_MAX_INSTALLMENTS = Number(process.env.CARD_MAX_INSTALLMENTS || 24);

/* ---------------- Mercado Pago ---------------- */

async function mp(path, { method = "GET", body, idempotencyKey } = {}) {
  const res = await fetch(`${MP_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(idempotencyKey && { "X-Idempotency-Key": idempotencyKey }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Mercado Pago ${method} ${path} -> ${res.status}`);
    err.details = data;
    throw err;
  }
  return data;
}

let availableTypesCache;
// Tipos de medio de pago que hay que excluir del checkout para dejar solo los permitidos.
async function getNotAllowedTypes(allowed = ALLOWED_TYPES) {
  if (!availableTypesCache) {
    const methods = await mp("/v1/payment_methods");
    availableTypesCache = [...new Set(methods.map((m) => m.payment_type_id))];
    console.log(
      "Tipos excluidos del checkout:",
      availableTypesCache.filter((t) => !ALLOWED_TYPES.includes(t)).join(", ") || "(ninguno)",
    );
  }
  return availableTypesCache.filter((t) => !allowed.includes(t));
}

// Configuración de medios y cuotas según la forma de pago de la reserva.
async function paymentMethodConfig(booking) {
  if (booking.payment_mode === "tarjeta")
    return { not_allowed_types: await getNotAllowedTypes(CARD_TYPES), max_installments: CARD_MAX_INSTALLMENTS };
  return { not_allowed_types: await getNotAllowedTypes(), max_installments: 1 };
}

// Cuotas de tarjeta que eligió el viajero, según la orden de Mercado Pago (null si no lo informa).
function orderInstallments(order) {
  const n = Number(order.transactions?.payments?.[0]?.payment_method?.installments);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/* ---------------- Utilidades ---------------- */

const minutesFromNow = (m) => new Date(Date.now() + m * 60_000).toISOString();
const bookingCode = () => `R-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

/* ---------------- Cobro de una cuota ---------------- */

// Crea el cobro de una cuota: convierte su monto USD a pesos con el BNA del momento,
// guarda la cotización usada y crea la orden de Checkout Pro en 1 pago.
async function createInstallmentPayment({ booking, installment, claimTokenHash = null, rate }) {
  rate ??= await getUsdRate();
  const amountArs = usdCentsToArs(installment.amount_usd_cents, rate.sell);
  const paymentId = `pay_${crypto.randomUUID()}`;
  const pkg = packageInfo(booking.package_id, booking.departure_id);

  await db.prepare(
    `INSERT INTO payments (id, booking_id, installment_id, channel, currency, amount, amount_usd_cents,
       fx_rate, fx_source, fx_updated_at, status, claim_token_hash, created_at, expires_at)
     VALUES (?, ?, ?, 'mercadopago', 'ARS', ?, ?, ?, ?, ?, 'creado', ?, ?, ?)`,
  ).run(
    paymentId,
    booking.id,
    installment.id,
    amountArs.toFixed(2),
    installment.amount_usd_cents,
    rate.sell,
    rate.source,
    rate.sourceUpdatedAt,
    claimTokenHash,
    nowIso(),
    minutesFromNow(PAYMENT_WINDOW_MIN),
  );

  try {
    const title =
      booking.payment_mode === "tarjeta"
        ? `${pkg.packageName} · pago total con tarjeta en cuotas`
        : `${pkg.packageName} · cuota ${installment.number} de ${booking.plan_count}`;
    const order = await mp("/v1/orders", {
      method: "POST",
      idempotencyKey: paymentId,
      body: {
        type: "online",
        processing_mode: "manual",
        total_amount: amountArs.toFixed(2),
        external_reference: paymentId,
        description: title,
        expiration_time: `PT${PAYMENT_WINDOW_MIN}M`,
        payer: { email: booking.email },
        items: [
          {
            title,
            description: `${fmtUsd(installment.amount_usd_cents)} a ${rate.sell} ARS (${rate.source}) · reserva ${booking.id}`,
            unit_price: amountArs.toFixed(2),
            quantity: 1,
          },
        ],
        config: {
          payment_method: await paymentMethodConfig(booking),
          online: {
            success_url: `${PUBLIC_BASE_URL}/resultado.html?pago=${paymentId}`,
            failure_url: `${PUBLIC_BASE_URL}/resultado.html?pago=${paymentId}`,
            pending_url: `${PUBLIC_BASE_URL}/resultado.html?pago=${paymentId}`,
            auto_return: "all",
          },
        },
      },
    });
    await db.prepare("UPDATE payments SET mp_order_id = ?, checkout_url = ? WHERE id = ?").run(
      order.id,
      order.checkout_url,
      paymentId,
    );
    await db.prepare("UPDATE installments SET status = 'en_proceso' WHERE id = ? AND status = 'impaga'").run(installment.id);
    await audit("viajero", "pago_iniciado", {
      paymentId,
      bookingId: booking.id,
      cuota: installment.number,
      usd: usd(installment.amount_usd_cents),
      ars: amountArs,
      fx: rate.sell,
      fxSource: rate.source,
      mpOrderId: order.id,
    });
    return { paymentId, checkoutUrl: order.checkout_url, amountArs, rate };
  } catch (err) {
    await db.prepare("UPDATE payments SET status = 'error', status_detail = ? WHERE id = ?").run(err.message, paymentId);
    throw err;
  }
}

// Trae la orden de Mercado Pago y aplica su estado. Es idempotente: se puede llamar desde el
// webhook, desde la página de resultado y desde la conciliación, y cada pago se acredita una sola vez.
async function syncPayment(paymentId) {
  const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
  if (!payment?.mp_order_id || payment.status !== "creado") return payment;
  const order = await mp(`/v1/orders/${payment.mp_order_id}`);
  if (order.external_reference !== payment.id) {
    await audit("sistema", "alerta_referencia_distinta", { paymentId, orderRef: order.external_reference });
    return payment;
  }

  if (order.status === "processed") {
    if (Number(order.total_amount) !== Number(payment.amount)) {
      await audit("sistema", "alerta_monto_distinto", { paymentId, esperado: payment.amount, recibido: order.total_amount });
      return payment;
    }
    await approvePayment(payment, order);
  } else if (["failed", "canceled", "expired"].includes(order.status)) {
    await tx(async () => {
      await db.prepare("UPDATE payments SET status = ?, status_detail = ?, processed_at = ? WHERE id = ? AND status = 'creado'").run(
        order.status === "expired" ? "expirado" : "rechazado",
        order.status_detail ?? order.status,
        nowIso(),
        payment.id,
      );
      await db.prepare("UPDATE installments SET status = 'impaga' WHERE id = ? AND status = 'en_proceso'").run(payment.installment_id);
    });
    await audit("sistema", "pago_no_aprobado", { paymentId, status: order.status, detail: order.status_detail });
  } else if (order.status === "action_required" && payment.status_detail !== `action_required:${order.status_detail}`) {
    // No debería pasar en Checkout Pro: si una orden queda esperando una acción, que el equipo lo vea.
    await db.prepare("UPDATE payments SET status_detail = ? WHERE id = ?").run(`action_required:${order.status_detail}`, payment.id);
    await audit("sistema", "alerta_orden_requiere_accion", { paymentId, bookingId: payment.booking_id, detail: order.status_detail, mpOrderId: payment.mp_order_id });
  }
  return await db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
}

async function approvePayment(payment, order) {
  // payment se reasigna dentro de la transacción con las cuotas de tarjeta, para el comprobante.
  const result = await tx(async () => {
    const fresh = await db.prepare("SELECT status FROM payments WHERE id = ?").get(payment.id);
    if (fresh.status === "aprobado") return null; // ya procesado (RN-20)

    const cardInstallments = orderInstallments(order);
    await db.prepare(
      "UPDATE payments SET status = 'aprobado', status_detail = ?, processed_at = ?, card_installments = ? WHERE id = ?",
    ).run(order.status_detail ?? "accredited", nowIso(), cardInstallments, payment.id);
    payment = { ...payment, card_installments: cardInstallments };
    const inst = await db.prepare("SELECT * FROM installments WHERE id = ?").get(payment.installment_id);
    if (inst.status === "pagada") {
      // Entró un segundo pago para una cuota ya paga: lo decide el equipo (P-62).
      await audit("sistema", "alerta_pago_duplicado", { paymentId: payment.id, cuota: inst.number, bookingId: inst.booking_id });
      return null;
    }
    const settled = await settleInstallment({ paymentId: payment.id, installmentId: inst.id });
    if (settled.booking.payment_mode === "tarjeta")
      await db.prepare("UPDATE bookings SET card_installments = ? WHERE id = ?").run(cardInstallments, inst.booking_id);
    await audit("sistema", "pago_acreditado", {
      paymentId: payment.id,
      mpOrderId: payment.mp_order_id,
      bookingId: inst.booking_id,
      cuota: inst.number,
      ars: payment.amount,
      fx: payment.fx_rate,
      ...(cardInstallments && { cuotasTarjeta: cardInstallments }),
    });
    return settled;
  });
  if (result) await notifyPayment({ ...result, payment });
}

// Paga la próxima cuota impaga de una reserva confirmada (cuotas en orden de vencimiento, P-54).
// Si ya hay un pago abierto y vigente para esa cuota se reutiliza (mismo monto y cotización);
// si no, se crea uno nuevo con el dólar del momento (P-12).
async function payNextInstallment(booking) {
  const inst = await db
    .prepare("SELECT * FROM installments WHERE booking_id = ? AND status != 'pagada' ORDER BY number LIMIT 1")
    .get(booking.id);
  if (!inst) return null;
  const open = await db
    .prepare("SELECT * FROM payments WHERE installment_id = ? AND status = 'creado' AND expires_at > ? ORDER BY created_at DESC LIMIT 1")
    .get(inst.id, minutesFromNow(5));
  if (open?.checkout_url) return { paymentId: open.id, checkoutUrl: open.checkout_url };
  const pay = await createInstallmentPayment({ booking, installment: inst });
  return { paymentId: pay.paymentId, checkoutUrl: pay.checkoutUrl };
}

// Libera cupos de reservas que no pagaron la cuota 1 a tiempo.
async function expireHolds() {
  const expired = await db
    .prepare("SELECT id FROM bookings WHERE status = 'pendiente_pago' AND hold_expires_at <= ?")
    .all(nowIso());
  for (const { id } of expired) {
    await db.prepare("UPDATE bookings SET status = 'vencida' WHERE id = ? AND status = 'pendiente_pago'").run(id);
    await audit("sistema", "reserva_vencida", { bookingId: id });
  }
}

// Conciliación: revisa los pagos iniciados que todavía no tienen resultado (RN-20).
async function reconcile() {
  const pending = await db
    .prepare("SELECT id FROM payments WHERE status = 'creado' AND mp_order_id IS NOT NULL AND created_at > ?")
    .all(new Date(Date.now() - 3 * 86_400_000).toISOString());
  for (const { id } of pending) {
    await syncPayment(id).catch((e) => console.error("[conciliación]", id, e.message));
  }
}

/* ---------------- App ---------------- */

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));
// /1, /2 y /3: la landing con la intro del logo con video de los bocetos A, B y C (ver variantes.js)
app.get(VARIANTES.map((n) => `/${n}`), async (req, res, next) => {
  if (req.path.endsWith("/")) return res.redirect(301, req.path.slice(0, -1));
  try {
    res.type("html").set("Cache-Control", "no-cache").send(await renderVariante(req.path.slice(1)));
  } catch (err) {
    next(err);
  }
});
app.use(express.static(fileURLToPath(new URL("./public", import.meta.url)), { extensions: ["html"] }));

const ip = (req) => req.ip ?? "?";

// Health check de Render: responde 200 si el proceso y la base andan.
app.get("/healthz", async (_req, res) => {
  try {
    await db.prepare("SELECT 1").get();
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

// Catálogo con cupos, planes posibles y la cotización actual para mostrar el monto estimado en pesos.
app.get("/api/catalog", async (_req, res) => {
  const taken = await seatsTakenAll();
  let rate = null;
  try {
    rate = await getUsdRate();
  } catch {
    /* la landing muestra precios en USD igual */
  }
  const today = todayAR();
  res.json({
    rate: rate && { sell: rate.sell, source: rate.source, updatedAt: rate.sourceUpdatedAt },
    paymentWindowMinutes: PAYMENT_WINDOW_MIN,
    cardMaxInstallments: CARD_MAX_INSTALLMENTS,
    // Solo salidas a las que todavía se llega a cobrar antes de la fecha límite.
    packages: getPackages({ publishedOnly: true })
      .map((pkg) => ({ ...pkg, departures: pkg.departures.filter((d) => payDeadline(d.date) >= today) }))
      .filter((pkg) => pkg.departures.length)
      .map((pkg) => ({
      id: pkg.id,
      name: pkg.name,
      nights: pkg.nights,
      description: pkg.description,
      includes: pkg.includes,
      featured: !!pkg.featured,
      priceUsd: pkg.priceUsd,
      departures: pkg.departures.map((dep) => {
        const left = Math.max(0, dep.seats - (taken.get(dep.id) ?? 0));
        return {
          id: dep.id,
          date: dep.date,
          returnDate: dep.returnDate,
          seats: dep.seats,
          seatsLeft: left,
          payBy: payDeadline(dep.date),
          plans: PLAN_OPTIONS.map((count) => {
            const schedule = buildSchedule(pkg.priceUsd, count, dep.date, today);
            return schedule
              ? { count, available: true, schedule: schedule.map((s) => ({ ...s, amountUsd: usd(s.amountUsdCents) })) }
              : { count, available: false };
          }),
        };
      }),
    })),
  });
});

const NAME_RE = /^[\p{L}][\p{L}' -]{0,59}$/u;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9][0-9 ()-]{7,24}$/;

// Crea la reserva, retiene el cupo y genera el cobro de la cuota 1.
app.post("/api/reservas", async (req, res) => {
  if (!rateLimit(`reserva:${ip(req)}`, 10, 3_600_000))
    return res.status(429).json({ error: "Demasiados intentos. Probá de nuevo en un rato." });

  const b = req.body ?? {};
  if (b.web) return res.status(400).json({ error: "Solicitud inválida" }); // honeypot
  const errors = {};
  const nombre = String(b.nombre ?? "").trim();
  const apellido = String(b.apellido ?? "").trim();
  const email = String(b.email ?? "").trim().toLowerCase();
  const telefono = String(b.telefono ?? "").trim();
  // "tarjeta": el total al reservar con tarjeta de crédito en cuotas. Si no, la cantidad de cuotas propias.
  const tarjeta = b.cuotas === "tarjeta";
  const cuotas = tarjeta ? 1 : Number(b.cuotas);
  if (!NAME_RE.test(nombre)) errors.nombre = "Revisá el nombre.";
  if (!NAME_RE.test(apellido)) errors.apellido = "Revisá el apellido.";
  if (!EMAIL_RE.test(email) || email.length > 120) errors.email = "Revisá el email.";
  if (!PHONE_RE.test(telefono)) errors.telefono = "Ingresá el teléfono con código de país.";
  if (!PLAN_OPTIONS.includes(cuotas)) errors.cuotas = "Elegí un plan de cuotas.";
  if (b.terms !== true) errors.terms = "Necesitamos que aceptes los términos.";
  const found = findDeparture(String(b.salida ?? ""), { publishedOnly: true });
  if (!found) errors.salida = "Elegí una fecha de salida.";
  if (Object.keys(errors).length) return res.status(400).json({ error: "Revisá los datos marcados.", fields: errors });

  const { pkg, dep } = found;
  const schedule = buildSchedule(pkg.priceUsd, cuotas, dep.date);
  if (!schedule)
    return res.status(400).json({
      error: `Con ${cuotas} cuotas no llegás a completar el pago antes del ${payDeadline(dep.date)}. Elegí menos cuotas.`,
      fields: { cuotas: "No entra en el plazo de esta salida." },
    });

  let rate;
  try {
    rate = await getUsdRate();
  } catch {
    return res.status(503).json({ error: "No pudimos obtener la cotización del dólar. Probá en unos minutos." });
  }

  const claimToken = randomToken();
  let booking, firstInstallment;
  try {
    ({ booking, firstInstallment } = await tx(async () => {
      // Si la misma persona tenía un intento sin pagar del mismo paquete, se reemplaza por este.
      await db.prepare(
        "UPDATE bookings SET status = 'vencida' WHERE email = ? AND package_id = ? AND status = 'pendiente_pago'",
      ).run(email, pkg.id);

      const active = await db
        .prepare("SELECT id FROM bookings WHERE email = ? AND package_id = ? AND status IN ('confirmada', 'completada')")
        .get(email, pkg.id);
      if (active) throw Object.assign(new Error("duplicada"), { code: "DUP", bookingId: active.id });

      if ((await seatsTaken(dep.id)) >= dep.seats) throw Object.assign(new Error("agotada"), { code: "SOLD_OUT" });

      const id = bookingCode();
      const now = nowIso();
      await db.prepare(
        `INSERT INTO bookings (id, email, first_name, last_name, phone, package_id, departure_id, plan_count,
           price_usd_cents, status, hold_expires_at, terms_version, terms_accepted_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente_pago', ?, ?, ?, ?)`,
      ).run(id, email, nombre, apellido, telefono, pkg.id, dep.id, cuotas, Math.round(pkg.priceUsd * 100),
        minutesFromNow(PAYMENT_WINDOW_MIN), TERMS_VERSION, now, now);
      if (tarjeta) await db.prepare("UPDATE bookings SET payment_mode = 'tarjeta' WHERE id = ?").run(id);
      const ins = db.prepare(
        "INSERT INTO installments (booking_id, number, amount_usd_cents, due_date) VALUES (?, ?, ?, ?)",
      );
      for (const s of schedule) await ins.run(id, s.number, s.amountUsdCents, s.dueDate);
      await audit("viajero", "reserva_creada", { bookingId: id, email, departure: dep.id, cuotas: tarjeta ? "tarjeta" : cuotas, ip: ip(req) });
      return {
        booking: await db.prepare("SELECT * FROM bookings WHERE id = ?").get(id),
        firstInstallment: await db.prepare("SELECT * FROM installments WHERE booking_id = ? AND number = 1").get(id),
      };
    }));
  } catch (err) {
    if (err.code === "DUP")
      return res.status(409).json({
        error: "Ya tenés una reserva activa de este paquete. Entrá a tu cuenta para verla.",
        login: true,
      });
    if (err.code === "SOLD_OUT")
      return res.status(409).json({ error: "Esa salida se acaba de agotar. Elegí otra fecha.", fields: { salida: "Agotada" } });
    throw err;
  }

  try {
    const pay = await createInstallmentPayment({
      booking,
      installment: firstInstallment,
      claimTokenHash: hashToken(claimToken),
      rate,
    });
    // Permite que este navegador cree la contraseña apenas vuelva de Mercado Pago, sin esperar el email.
    res.cookie("claim", claimToken, cookieOptions(2 * 86_400_000));
    res.json({ bookingId: booking.id, paymentId: pay.paymentId, checkoutUrl: pay.checkoutUrl });
  } catch (err) {
    console.error(err.message, JSON.stringify(err.details ?? ""));
    await db.prepare("UPDATE bookings SET status = 'vencida' WHERE id = ?").run(booking.id);
    res.status(502).json({ error: "No pudimos iniciar el pago. Probá de nuevo en unos minutos." });
  }
});

// Estado de un pago, para la página de resultado. Consulta a Mercado Pago (no confía en la URL de retorno).
app.get("/api/pagos/:id", async (req, res) => {
  if (!/^pay_[0-9a-f-]{36}$/.test(req.params.id)) return res.status(400).json({ error: "Pago inválido" });
  let payment;
  try {
    payment = await syncPayment(req.params.id);
  } catch (err) {
    console.error(err.message, JSON.stringify(err.details ?? ""));
    payment = await db.prepare("SELECT * FROM payments WHERE id = ?").get(req.params.id);
  }
  if (!payment) return res.status(404).json({ error: "Pago no encontrado" });

  const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").get(payment.booking_id);
  const inst = await db.prepare("SELECT number, amount_usd_cents FROM installments WHERE id = ?").get(payment.installment_id);
  const user = booking.user_id ? await db.prepare("SELECT password_hash FROM users WHERE id = ?").get(booking.user_id) : null;
  const claim = parseCookies(req).claim;
  const ownsClaim = !!claim && !!payment.claim_token_hash && hashToken(claim) === payment.claim_token_hash;
  const viewerId = sessionUserId(req);
  const isOwner = ownsClaim || (viewerId && viewerId === booking.user_id);

  res.json({
    status: payment.status, // creado | aprobado | rechazado | expirado | error
    cuota: inst.number,
    cuotas: booking.plan_count,
    paymentMode: booking.payment_mode,
    cardInstallments: payment.card_installments,
    usd: usd(inst.amount_usd_cents),
    ars: Number(payment.amount),
    fx: payment.fx_rate,
    fxSource: payment.fx_source,
    // Los datos de la reserva solo se muestran a quien la hizo.
    booking: isOwner
      ? { id: booking.id, status: booking.status, firstName: booking.first_name, email: booking.email, ...packageInfo(booking.package_id, booking.departure_id) }
      : null,
    account: {
      exists: !!user,
      needsPassword: !!user && !user.password_hash,
      canActivateHere: ownsClaim && !!user && !user.password_hash,
      loggedIn: !!viewerId && viewerId === booking.user_id,
    },
  });
});

/* ---------------- Cuenta del viajero ---------------- */

function validPassword(p) {
  return typeof p === "string" && p.length >= 8 && p.length <= 128;
}

// Define la contraseña: con el enlace del email (token) o desde el navegador que pagó (cookie claim).
app.post("/api/cuenta/activar", async (req, res) => {
  if (!rateLimit(`activar:${ip(req)}`, 20, 900_000)) return res.status(429).json({ error: "Demasiados intentos." });
  const { token, paymentId, password } = req.body ?? {};
  if (!validPassword(password)) return res.status(400).json({ error: "La contraseña tiene que tener al menos 8 caracteres." });

  let userId;
  if (token) {
    const row = await db.prepare("SELECT * FROM tokens WHERE token_hash = ? AND purpose = 'activar'").get(hashToken(String(token)));
    if (!row || row.used_at || row.expires_at < nowIso())
      return res.status(400).json({ error: "El enlace venció o ya se usó. Pedí uno nuevo.", expired: true });
    userId = row.user_id;
    await db.prepare("UPDATE tokens SET used_at = ? WHERE token_hash = ?").run(nowIso(), row.token_hash);
  } else if (paymentId) {
    const claim = parseCookies(req).claim;
    const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").get(String(paymentId));
    if (!claim || !payment || payment.status !== "aprobado" || hashToken(claim) !== payment.claim_token_hash)
      return res.status(403).json({ error: "No pudimos validar el pago. Usá el enlace que te enviamos por email." });
    const booking = await db.prepare("SELECT user_id FROM bookings WHERE id = ?").get(payment.booking_id);
    const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(booking.user_id);
    if (user.password_hash) return res.status(409).json({ error: "Tu cuenta ya tiene contraseña. Iniciá sesión." });
    userId = user.id;
    res.clearCookie("claim", { path: "/" });
  } else {
    return res.status(400).json({ error: "Falta el enlace de activación." });
  }

  await db.prepare("UPDATE users SET password_hash = ?, activated_at = COALESCE(activated_at, ?) WHERE id = ?").run(
    await hashPassword(password),
    nowIso(),
    userId,
  );
  await audit("viajero", "contrasena_definida", { userId });
  startSession(res, userId);
  res.json({ ok: true });
});

// Envía un enlace para crear o recuperar la contraseña. Siempre responde lo mismo (no revela si el email existe).
app.post("/api/cuenta/enlace", async (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  if (!rateLimit(`enlace:${ip(req)}`, 5, 900_000)) return res.status(429).json({ error: "Demasiados intentos." });
  const user = await db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (user) await sendAccessEmail(user);
  res.json({ ok: true });
});

app.post("/api/login", async (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!rateLimit(`login:${ip(req)}:${email}`, 8, 900_000))
    return res.status(429).json({ error: "Demasiados intentos. Esperá 15 minutos." });
  const user = await db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !(await verifyPassword(password, user.password_hash)))
    return res.status(401).json({ error: "Email o contraseña incorrectos." });
  startSession(res, user.id);
  res.json({ ok: true });
});

app.post("/api/logout", (_req, res) => {
  endSession(res);
  res.json({ ok: true });
});

async function requireUser(req, res) {
  const id = sessionUserId(req);
  const user = id && await db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!user) {
    res.status(401).json({ error: "Iniciá sesión." });
    return null;
  }
  return user;
}

// Perfil del viajero: sus reservas, el paquete y las cuotas con lo pagado en pesos.
app.get("/api/me", async (req, res) => {
  const user = await requireUser(req, res);
  if (!user) return;
  // Actualiza pagos que quedaron en proceso antes de mostrarlos.
  const pendingPays = await db
    .prepare(
      "SELECT p.id FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.user_id = ? AND p.status = 'creado' AND p.mp_order_id IS NOT NULL",
    )
    .all(user.id);
  for (const { id } of pendingPays) await syncPayment(id).catch(() => {});

  let rate = null;
  try {
    rate = await getUsdRate();
  } catch {}

  const rows = await db
    .prepare("SELECT * FROM bookings WHERE user_id = ? AND status IN ('confirmada', 'completada') ORDER BY created_at DESC")
    .all(user.id);
  const bookings = await Promise.all(
    rows.map(async (b) => {
      const installments = (
        await db.prepare(
          `SELECT i.number, i.amount_usd_cents, i.due_date, i.status, i.paid_at,
                  p.amount AS paid_ars, p.fx_rate, p.fx_source, p.channel, p.currency
           FROM installments i LEFT JOIN payments p ON p.id = i.payment_id
           WHERE i.booking_id = ? ORDER BY i.number`,
        ).all(b.id)
      ).map((i) => ({
          number: i.number,
          usd: usd(i.amount_usd_cents),
          dueDate: i.due_date,
          status: i.status,
          paidAt: i.paid_at,
          paid: i.status === "pagada"
            ? { amount: Number(i.paid_ars), currency: i.currency, fx: i.fx_rate, fxSource: i.fx_source, channel: i.channel }
            : null,
          estimatedArs: i.status !== "pagada" && rate ? usdCentsToArs(i.amount_usd_cents, rate.sell) : null,
        }));
      const paidUsd = installments.filter((i) => i.status === "pagada").reduce((s, i) => s + i.usd, 0);
      return {
        id: b.id,
        packageId: b.package_id,
        status: b.status,
        planCount: b.plan_count,
        paymentMode: b.payment_mode,
        planLabel: planLabel(b),
        priceUsd: usd(b.price_usd_cents),
        paidUsd: Math.round(paidUsd * 100) / 100,
        payBy: payDeadline(packageInfo(b.package_id, b.departure_id).departureDate),
        ...packageInfo(b.package_id, b.departure_id),
        installments,
      };
    }),
  );

  res.json({
    user: { firstName: user.first_name, lastName: user.last_name, email: user.email, phone: user.phone },
    rate: rate && { sell: rate.sell, source: rate.source, updatedAt: rate.sourceUpdatedAt },
    bookings,
  });
});

// Paga la próxima cuota impaga de una reserva, en pesos al BNA del momento (P-12).
app.post("/api/cuotas/pagar", async (req, res) => {
  const user = await requireUser(req, res);
  if (!user) return;
  const booking = await db
    .prepare("SELECT * FROM bookings WHERE id = ? AND user_id = ? AND status = 'confirmada'")
    .get(String(req.body?.bookingId ?? ""), user.id);
  if (!booking) return res.status(404).json({ error: "No encontramos una reserva con cuotas pendientes." });
  try {
    const pay = await payNextInstallment(booking);
    if (!pay) return res.status(400).json({ error: "No hay cuotas pendientes." });
    res.json(pay);
  } catch (err) {
    console.error(err.message, JSON.stringify(err.details ?? ""));
    res.status(502).json({ error: "No pudimos iniciar el pago. Probá de nuevo en unos minutos." });
  }
});

/* ---------------- Enlace de pago de los recordatorios ---------------- */

// Lo que muestra pagar.html antes de ir a Mercado Pago. No crea ningún cobro (los filtros de
// correo abren los enlaces solos): el cobro se crea recién con el POST, al tocar "Pagar".
app.get("/api/pagar-enlace", async (req, res) => {
  if (!rateLimit(`enlace-pago:${ip(req)}`, 60, 900_000)) return res.status(429).json({ error: "Demasiados intentos." });
  const booking = await bookingFromPayLink(req.query.t);
  if (!booking) return res.status(410).json({ error: "El enlace venció o no es válido.", expired: true });
  const pkg = packageInfo(booking.package_id, booking.departure_id);
  const base = { bookingId: booking.id, firstName: booking.first_name, packageName: pkg.packageName, departureDate: pkg.departureDate };
  if (booking.status === "completada") return res.json({ ...base, state: "completada" });
  if (booking.status !== "confirmada") return res.json({ ...base, state: "inactiva" });

  const inst = await db
    .prepare("SELECT * FROM installments WHERE booking_id = ? AND status != 'pagada' ORDER BY number LIMIT 1")
    .get(booking.id);
  let rate = null;
  try {
    rate = await getUsdRate();
  } catch {}
  res.json({
    ...base,
    state: "pendiente",
    cuota: inst.number,
    cuotas: booking.plan_count,
    usd: usd(inst.amount_usd_cents),
    dueDate: inst.due_date,
    estimatedArs: rate ? usdCentsToArs(inst.amount_usd_cents, rate.sell) : null,
    rate: rate && { sell: rate.sell, source: rate.source },
    paymentWindowMinutes: PAYMENT_WINDOW_MIN,
  });
});

app.post("/api/pagar-enlace", async (req, res) => {
  if (!rateLimit(`enlace-pago:${ip(req)}`, 60, 900_000)) return res.status(429).json({ error: "Demasiados intentos." });
  const booking = await bookingFromPayLink(req.body?.t);
  if (!booking) return res.status(410).json({ error: "El enlace venció o no es válido.", expired: true });
  if (booking.status !== "confirmada") return res.status(409).json({ error: "Esta reserva no tiene cuotas pendientes." });
  try {
    const pay = await payNextInstallment(booking);
    if (!pay) return res.status(409).json({ error: "Esta reserva no tiene cuotas pendientes." });
    res.json(pay);
  } catch (err) {
    console.error(err.message, JSON.stringify(err.details ?? ""));
    const noRate = /cotización/i.test(err.message);
    res.status(noRate ? 503 : 502).json({
      error: noRate
        ? "No pudimos obtener la cotización del dólar. Probá en unos minutos."
        : "No pudimos iniciar el pago. Probá de nuevo en unos minutos.",
    });
  }
});

/* ---------------- Webhook ---------------- */

function isValidSignature(req) {
  if (!MP_WEBHOOK_SECRET) return true; // sin secreto configurado no se valida (solo para desarrollo)
  const signature = req.get("x-signature") ?? "";
  const requestId = req.get("x-request-id") ?? "";
  const parts = Object.fromEntries(signature.split(",").map((p) => p.trim().split("=")));
  const dataId = String(req.query["data.id"] ?? req.body?.data?.id ?? "").toLowerCase();
  if (!parts.ts || !parts.v1) return false;
  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto.createHmac("sha256", MP_WEBHOOK_SECRET).update(manifest).digest("hex");
  return expected.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
}

// Configurá esta URL en Tu app > Webhooks, evento "Order (Mercado Pago)".
app.post("/webhooks/mercadopago", async (req, res) => {
  const valid = isValidSignature(req);
  console.log(`[webhook] ${nowIso()} type=${req.body?.type} action=${req.body?.action} id=${req.body?.data?.id} firma=${valid ? "ok" : "INVÁLIDA"}`);
  if (!valid) {
    await audit("sistema", "alerta_firma_invalida", { dataId: req.body?.data?.id });
    return res.sendStatus(401);
  }
  res.sendStatus(200);
  const orderId = req.body?.data?.id;
  if (req.body?.type !== "order" || !orderId) return;
  const payment = await db.prepare("SELECT id, booking_id FROM payments WHERE mp_order_id = ?").get(String(orderId));
  if (!payment) return console.warn("Webhook de una order desconocida:", orderId);
  await audit("sistema", "notificacion_mp", { paymentId: payment.id, bookingId: payment.booking_id, mpOrderId: orderId, action: req.body?.action, firmaValidada: !!MP_WEBHOOK_SECRET });
  try {
    await syncPayment(payment.id);
  } catch (err) {
    console.error("Error procesando webhook:", err.message, JSON.stringify(err.details ?? ""));
  }
});

registerAdmin(app);

// Pedidos a direcciones que no existen (útil para detectar una URL de webhook mal cargada).
app.use((req, res) => {
  if (req.method !== "GET") console.warn(`[404] ${req.method} ${req.originalUrl}`);
  res.status(404).json({ error: "No encontrado" });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Error inesperado. Probá de nuevo." });
});

setInterval(() => expireHolds().catch((e) => console.error("[vencimientos]", e.message)), 60_000).unref();
setInterval(() => reconcile().catch(() => {}), 15 * 60_000).unref();
const runReminders = () => sendDueReminders().catch((e) => console.error("[recordatorios]", e.message));
setInterval(runReminders, 30 * 60_000).unref();

// Usuario del panel definido por variables de entorno. Sirve donde no hay consola para correr
// `npm run admin` ni disco persistente (Render gratis): se crea al arrancar si no existe.
async function ensureEnvAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;
  if (password.length < 12) return console.error("[panel] ADMIN_PASSWORD tiene que tener al menos 12 caracteres.");
  if (await db.prepare("SELECT 1 FROM admins WHERE email = ?").get(email)) return;
  await db.prepare("INSERT INTO admins (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)").run(
    email, process.env.ADMIN_NAME?.trim() || "Equipo 128BPM", await hashPassword(password), nowIso(),
  );
  await audit("sistema", "equipo_alta", { email, origen: "ADMIN_EMAIL" });
  console.log(`[panel] Usuario ${email} creado desde ADMIN_EMAIL.`);
}

const server = app.listen(Number(PORT), () => {
  console.log(`128BPM Trips en http://localhost:${PORT}`);
  console.log(`Base de datos: ${dbLabel}`);
  if (!MP_WEBHOOK_SECRET) console.warn("Sin MP_WEBHOOK_SECRET: las notificaciones no se validan (solo para desarrollo).");
  ensureEnvAdmin().catch((e) => console.error("[panel]", e.message));
  expireHolds().catch((e) => console.error("[vencimientos]", e.message));
  runReminders();
  getNotAllowedTypes().catch((e) => console.error("No se pudieron leer los medios de pago:", e.message));
  getUsdRate()
    .then((r) => console.log(`Dólar ${r.source}: $${r.sell}`))
    .catch((e) => console.error(e.message));
});

// Render manda SIGTERM antes de cada deploy: se dejan de aceptar pedidos y se cierra la base
// para que el WAL de SQLite quede volcado en el disco.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    console.log(`${signal}: cerrando…`);
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
