// Reglas compartidas entre los pagos de Mercado Pago y los que carga el equipo en el panel.
import { getPackage } from "./catalog.js";
import { db, nowIso, audit } from "./db.js";
import { randomToken, hashToken } from "./auth.js";
import { sendMail } from "./mail.js";

// En Render, si no se define PUBLIC_BASE_URL, se usa la URL .onrender.com del servicio.
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";
export const ACTIVATION_DAYS = 7; // RN-10
export const LATE_DAYS = 5; // RN-25: 5 días después del vencimiento la reserva pasa a "Con atraso"
export const PAY_LINK_DAYS = 30; // validez del enlace de pago de los recordatorios
export const TERMS_VERSION = "2026-12-v1"; // versión de Términos, Privacidad y Cancelación aceptada

export const usd = (cents) => cents / 100;
export const fmtUsd = (cents) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD" }).format(cents / 100);
export const fmtArs = (n) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);

export const CHANNEL_LABEL = {
  mercadopago: "Mercado Pago",
  efectivo: "Efectivo en el local",
  transferencia: "Transferencia",
};

// Texto del plan para la cuenta, el panel y los reportes.
export function planLabel(b) {
  if (b.payment_mode === "tarjeta")
    return b.card_installments > 1 ? `Tarjeta de crédito en ${b.card_installments} cuotas` : "Tarjeta de crédito";
  return b.plan_count === 1 ? "Pago único" : `${b.plan_count} cuotas sin interés`;
}

export function packageInfo(pkgId, depId) {
  const pkg = getPackage(pkgId);
  const dep = pkg?.departures.find((d) => d.id === depId);
  return {
    packageName: pkg?.name ?? pkgId,
    nights: pkg?.nights,
    includes: pkg?.includes ?? [],
    departureDate: dep?.date,
    returnDate: dep?.returnDate,
  };
}

// Crea un enlace para definir la contraseña (7 días). Devuelve el token en claro, que solo va por email.
export async function createAccessToken(userId) {
  const token = randomToken();
  await db.prepare("INSERT INTO tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, 'activar', ?)").run(
    hashToken(token),
    userId,
    new Date(Date.now() + ACTIVATION_DAYS * 86_400_000).toISOString(),
  );
  return token;
}

export const accessLink = (token) => `${PUBLIC_BASE_URL}/cuenta.html?token=${token}`;

// Enlace para pagar la próxima cuota de una reserva sin iniciar sesión (va en los recordatorios).
// No fija la cuota ni el monto: al usarlo se cobra la próxima impaga con el dólar del momento.
export async function createPayLink(booking) {
  const token = randomToken();
  await db.prepare("INSERT INTO tokens (token_hash, user_id, purpose, expires_at, booking_id) VALUES (?, ?, 'pagar', ?, ?)").run(
    hashToken(token),
    booking.user_id,
    new Date(Date.now() + PAY_LINK_DAYS * 86_400_000).toISOString(),
    booking.id,
  );
  return `${PUBLIC_BASE_URL}/pagar.html?t=${token}`;
}

// Reserva de un enlace de pago vigente, o null.
export async function bookingFromPayLink(token) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const row = await db
    .prepare("SELECT booking_id FROM tokens WHERE token_hash = ? AND purpose = 'pagar' AND expires_at > ?")
    .get(hashToken(token), nowIso());
  return row ? await db.prepare("SELECT * FROM bookings WHERE id = ?").get(row.booking_id) : null;
}

// Marca una cuota como pagada y deja la reserva y la cuenta del viajero al día.
// Se llama DENTRO de una transacción. Devuelve lo necesario para avisar por email.
export async function settleInstallment({ paymentId, installmentId, paidAt = nowIso() }) {
  const inst = await db.prepare("SELECT * FROM installments WHERE id = ?").get(installmentId);
  await db.prepare("UPDATE installments SET status = 'pagada', paid_at = ?, payment_id = ? WHERE id = ?").run(
    paidAt,
    paymentId,
    inst.id,
  );
  await db.prepare("UPDATE payments SET paid_at = ? WHERE id = ?").run(paidAt, paymentId);

  const booking = await db.prepare("SELECT * FROM bookings WHERE id = ?").get(inst.booking_id);
  if (booking.status === "vencida" || booking.status === "cancelada") {
    // Pagó después de que se liberó el cupo: se confirma igual y el equipo revisa el cupo.
    await audit("sistema", "alerta_pago_tras_vencimiento", { bookingId: booking.id, status: booking.status });
  }
  const unpaid = (
    await db.prepare("SELECT COUNT(*) AS n FROM installments WHERE booking_id = ? AND status != 'pagada'").get(booking.id)
  ).n;
  const newStatus = unpaid === 0 ? "completada" : "confirmada";

  // La cuenta del viajero se crea con el primer pago aprobado.
  let user = await db.prepare("SELECT * FROM users WHERE email = ?").get(booking.email);
  if (!user) {
    const info = await db
      .prepare("INSERT INTO users (email, first_name, last_name, phone, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(booking.email, booking.first_name, booking.last_name, booking.phone, nowIso());
    user = await db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
    await audit("sistema", "cuenta_creada", { userId: user.id, bookingId: booking.id });
  }
  await db.prepare("UPDATE bookings SET status = ?, user_id = ?, hold_expires_at = NULL WHERE id = ?").run(
    newStatus,
    user.id,
    booking.id,
  );
  // Otros intentos sin pagar de la misma persona y paquete dejan de retener lugar.
  await db.prepare(
    "UPDATE bookings SET status = 'vencida' WHERE email = ? AND package_id = ? AND status = 'pendiente_pago' AND id != ?",
  ).run(booking.email, booking.package_id, booking.id);

  const activationToken = user.password_hash ? null : await createAccessToken(user.id);
  return { booking: { ...booking, status: newStatus, user_id: user.id }, inst, user, activationToken };
}

function paidLine(payment, inst) {
  if (payment.currency === "USD") return `${fmtUsd(inst.amount_usd_cents)}, pagado en dólares`;
  const tarjeta = payment.card_installments > 1 ? `, con tarjeta en ${payment.card_installments} cuotas (los intereses los cobra tu tarjeta)` : "";
  return `${fmtUsd(inst.amount_usd_cents)} = ${fmtArs(Number(payment.amount))} (dólar ${payment.fx_source} a $${payment.fx_rate})${tarjeta}`;
}

// Comprobante al viajero (con el enlace de acceso si todavía no tiene contraseña) y aviso al equipo.
export async function notifyPayment({ booking, inst, payment, user, activationToken }) {
  const pkg = packageInfo(booking.package_id, booking.departure_id);
  const medio = CHANNEL_LABEL[payment.channel] ?? payment.channel;
  const lines = [
    `Hola ${user.first_name}:`,
    "",
    booking.payment_mode === "tarjeta"
      ? `Recibimos el pago total de tu reserva ${booking.id}.`
      : `Recibimos el pago de la cuota ${inst.number} de ${booking.plan_count} de tu reserva ${booking.id}.`,
    `Paquete: ${pkg.packageName}, salida ${pkg.departureDate}.`,
    `${booking.payment_mode === "tarjeta" ? "Pago" : "Cuota"}: ${paidLine(payment, inst)}. Medio: ${medio}.`,
    "",
  ];
  if (activationToken) {
    lines.push(
      booking.payment_mode === "tarjeta"
        ? "Creamos tu cuenta para que veas tu paquete y tus pagos."
        : "Creamos tu cuenta para que veas tu paquete y pagues las próximas cuotas.",
      `Definí tu contraseña acá (vale ${ACTIVATION_DAYS} días): ${accessLink(activationToken)}`,
    );
  } else {
    lines.push(`Podés ver tu reserva y tus cuotas en ${PUBLIC_BASE_URL}/cuenta.html`);
  }
  lines.push("", "128BPM Trips");
  await sendMail({ to: booking.email, subject: `Pago recibido · reserva ${booking.id}`, text: lines.join("\n") });
  const total = booking.payment_mode === "tarjeta";
  await sendMail({
    to: process.env.TEAM_EMAIL || "equipo (configurá TEAM_EMAIL)",
    subject: `Pago acreditado · ${booking.id} · ${total ? "total con tarjeta en cuotas" : `cuota ${inst.number}/${booking.plan_count}`}`,
    text: `${booking.first_name} ${booking.last_name} (${booking.email}, ${booking.phone})\n${pkg.packageName} · salida ${pkg.departureDate}\n${total ? "Pago total" : `Cuota ${inst.number}`}: ${paidLine(payment, inst)} · ${medio}`,
  });
}

export async function sendAccessEmail(user) {
  const token = await createAccessToken(user.id);
  await sendMail({
    to: user.email,
    subject: "Tu acceso a 128BPM Trips",
    text: `Hola ${user.first_name}:\n\nDefiní tu contraseña acá (vale ${ACTIVATION_DAYS} días):\n${accessLink(token)}\n\nSi no lo pediste, ignorá este email.\n\n128BPM Trips`,
  });
}
