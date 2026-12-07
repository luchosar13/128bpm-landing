import { PAY_DEADLINE_DAYS } from "./catalog.js";

// Fechas como "YYYY-MM-DD" en hora de Argentina, para que "hoy" no cambie a las 21 h.
export function todayAR(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(now);
}

function addMonths(isoDate, months) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

export function addDays(isoDate, days) {
  const t = new Date(`${isoDate}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export function payDeadline(departureDate) {
  return addDays(departureDate, -PAY_DEADLINE_DAYS);
}

// Arma el plan: cuotas mensuales iguales en USD (centavos), la 1 vence hoy.
// Los centavos que sobran de la división van a la cuota 1, así siempre suman el total.
// Devuelve null si la última cuota vencería después de la fecha límite.
export function buildSchedule(priceUsd, count, departureDate, today = todayAR()) {
  const totalCents = Math.round(priceUsd * 100);
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const deadline = payDeadline(departureDate);

  const items = [];
  for (let i = 0; i < count; i++) {
    const dueDate = addMonths(today, i);
    if (dueDate > deadline) return null;
    items.push({ number: i + 1, amountUsdCents: base + (i === 0 ? remainder : 0), dueDate });
  }
  return items;
}
