// Recordatorios de cuotas por email, con un enlace para pagar sin iniciar sesión.
// - "vencimiento": el día que vence la cuota.
// - "atraso": cuando la reserva pasa a "Con atraso" (LATE_DAYS después del vencimiento).
// Cada cuota recibe cada tipo una sola vez (tabla reminders), aunque el servidor se reinicie.
import { db, tx, audit, nowIso } from "./db.js";
import { todayAR, addDays } from "./plan.js";
import { getUsdRate, usdCentsToArs } from "./fx.js";
import { sendMail } from "./mail.js";
import { packageInfo, createPayLink, fmtUsd, fmtArs, LATE_DAYS, PAY_LINK_DAYS } from "./domain.js";

// Los emails salen desde esta hora (Argentina), para no mandarlos a la madrugada.
const SEND_FROM_HOUR = Number(process.env.REMINDER_HOUR ?? 9);

const fmtDate = (iso) =>
  new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${iso}T12:00:00`));

function hourAR(now = new Date()) {
  return Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Argentina/Buenos_Aires", hour: "numeric", hourCycle: "h23" }).format(now),
  );
}

// Próxima cuota impaga (en orden, P-54) de cada reserva confirmada, si ya venció o vence hoy.
// Las que tienen un pago de Mercado Pago en curso (en_proceso) se revisan en la próxima pasada.
async function dueInstallments(today) {
  return db
    .prepare(
      `SELECT b.*, i.id AS inst_id, i.number, i.amount_usd_cents, i.due_date
       FROM bookings b JOIN installments i ON i.booking_id = b.id
       WHERE b.status = 'confirmada' AND b.user_id IS NOT NULL
         AND i.status = 'impaga' AND i.due_date <= ?
         AND i.number = (SELECT MIN(number) FROM installments WHERE booking_id = b.id AND status != 'pagada')`,
    )
    .all(today);
}

function reminderText({ row, kind, link, rate }) {
  const pkg = packageInfo(row.package_id, row.departure_id);
  const cuota = `la cuota ${row.number} de ${row.plan_count}`;
  const lines = [
    `Hola ${row.first_name}:`,
    "",
    kind === "atraso"
      ? `${cuota[0].toUpperCase()}${cuota.slice(1)} de tu reserva ${row.id} venció el ${fmtDate(row.due_date)} y todavía figura pendiente.`
      : `Hoy vence ${cuota} de tu reserva ${row.id}.`,
    `Paquete: ${pkg.packageName}, salida ${fmtDate(pkg.departureDate)}.`,
    "",
    `Cuota: ${fmtUsd(row.amount_usd_cents)}.`,
  ];
  if (rate) {
    lines.push(
      `Con el dólar ${rate.source} de hoy ($${rate.sell}) son aproximadamente ${fmtArs(usdCentsToArs(row.amount_usd_cents, rate.sell))}. El monto final en pesos se calcula con la cotización del momento en que pagás.`,
    );
  }
  lines.push(
    "",
    `Pagala acá, sin iniciar sesión: ${link}`,
    `El enlace vale ${PAY_LINK_DAYS} días.`,
    "",
    "Si ya la pagaste, ignorá este email. Si pagaste en el local o por transferencia y te sigue figurando, respondé este email.",
    "",
    "128BPM Trips",
  );
  return lines.join("\n");
}

export async function sendDueReminders({ now = new Date(), force = false } = {}) {
  if (!force && hourAR(now) < SEND_FROM_HOUR) return 0;
  const today = todayAR(now);
  const lateBefore = addDays(today, -LATE_DAYS); // mismo criterio que "Con atraso" en el panel
  const rows = await dueInstallments(today);
  if (!rows.length) return 0;

  let rate = null;
  try {
    rate = await getUsdRate();
  } catch {
    /* el email sale igual, sin el monto estimado en pesos */
  }

  let sent = 0;
  for (const row of rows) {
    const kind = row.due_date < lateBefore ? "atraso" : "vencimiento";
    // Se registra antes de enviar: si dos procesos corren a la vez, solo uno lo manda.
    const link = await tx(async () => {
      const ins = await db
        .prepare("INSERT OR IGNORE INTO reminders (installment_id, kind, sent_at) VALUES (?, ?, ?)")
        .run(row.inst_id, kind, nowIso());
      return ins.changes ? createPayLink(row) : null;
    });
    if (!link) continue;
    await sendMail({
      to: row.email,
      subject:
        kind === "atraso"
          ? `Cuota ${row.number} pendiente · reserva ${row.id}`
          : `Hoy vence tu cuota ${row.number} · reserva ${row.id}`,
      text: reminderText({ row, kind, link, rate }),
    });
    await audit("sistema", "recordatorio_enviado", { bookingId: row.id, cuota: row.number, tipo: kind });
    sent++;
  }
  return sent;
}
