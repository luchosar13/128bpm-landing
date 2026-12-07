import { db, nowIso, audit } from "./db.js";

// Dólar oficial BNA, cotización vendedor (P-11). dolarapi.com publica la del Banco Nación.
const FX_URL = process.env.FX_URL ?? "https://dolarapi.com/v1/dolares/oficial";
const CACHE_MS = Number(process.env.FX_CACHE_MINUTES ?? 10) * 60_000;
// Si la fuente no responde se usa el último valor guardado, siempre que no sea más viejo que esto.
// 72 h cubre un fin de semana largo, cuando el BNA no actualiza.
const MAX_AGE_MS = Number(process.env.FX_MAX_AGE_HOURS ?? 72) * 3_600_000;

let cache; // { sell, buy, source, sourceUpdatedAt, fetchedAt }

async function lastStored() {
  return db.prepare("SELECT * FROM fx_rates ORDER BY id DESC LIMIT 1").get();
}

async function fetchRate() {
  const res = await fetch(FX_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Cotización: HTTP ${res.status}`);
  const data = await res.json();
  const sell = Number(data.venta);
  const buy = Number(data.compra);
  if (!Number.isFinite(sell) || sell <= 0) throw new Error("Cotización: respuesta sin valor de venta");
  return { sell, buy, source: "BNA vendedor", sourceUpdatedAt: data.fechaActualizacion ?? null };
}

export async function getUsdRate() {
  // Valor manual, para pruebas o si el equipo necesita fijarlo un día puntual.
  if (process.env.FX_OVERRIDE) {
    const sell = Number(process.env.FX_OVERRIDE);
    return { sell, buy: sell, source: "Manual (FX_OVERRIDE)", sourceUpdatedAt: nowIso(), fetchedAt: nowIso() };
  }
  if (cache && Date.now() - Date.parse(cache.fetchedAt) < CACHE_MS) return cache;

  try {
    const rate = { ...(await fetchRate()), fetchedAt: nowIso() };
    await db.prepare(
      "INSERT INTO fx_rates (source, buy, sell, source_updated_at, fetched_at) VALUES (?, ?, ?, ?, ?)",
    ).run(rate.source, rate.buy, rate.sell, rate.sourceUpdatedAt, rate.fetchedAt);
    cache = rate;
    return rate;
  } catch (err) {
    const last = await lastStored();
    if (last && Date.now() - Date.parse(last.fetched_at) < MAX_AGE_MS) {
      console.warn(`[fx] ${err.message}. Uso el último valor guardado (${last.sell}).`);
      await audit("sistema", "fx_fallback", { error: err.message, sell: last.sell, fetchedAt: last.fetched_at });
      cache = {
        sell: last.sell,
        buy: last.buy,
        source: last.source,
        sourceUpdatedAt: last.source_updated_at,
        fetchedAt: last.fetched_at,
      };
      return cache;
    }
    await audit("sistema", "fx_unavailable", { error: err.message });
    throw new Error("No hay cotización del dólar disponible");
  }
}

// USD (centavos) → ARS, redondeado hacia arriba al peso entero.
export function usdCentsToArs(usdCents, rate) {
  return Math.ceil((usdCents * rate) / 100);
}
