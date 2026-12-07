// Catálogo de paquetes y salidas. Precios en USD (P-10).
// Vive en la base de datos y lo edita el equipo desde el panel (CU-11). El servidor siempre toma
// precio y cupo desde acá: nadie puede modificarlos desde el navegador.
import { db, nowIso } from "./db.js";

// Planes que puede elegir el viajero (P-20). Las cuotas son sin interés y en USD.
export const PLAN_OPTIONS = [1, 3, 6, 9];

// El viaje tiene que quedar pago 30 días antes de la salida (P-45, RN-16).
export const PAY_DEADLINE_DAYS = 30;

await db.exec(`
CREATE TABLE IF NOT EXISTS packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  nights TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  includes TEXT NOT NULL DEFAULT '[]',
  price_usd_cents INTEGER NOT NULL,
  featured INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS departures (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES packages(id),
  date TEXT NOT NULL,
  return_date TEXT NOT NULL,
  seats INTEGER NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS departures_package ON departures(package_id, date);
`);

// Datos iniciales: se cargan una sola vez, cuando la tabla está vacía.
// Londres → Ibiza USD 4.000 está definido; el resto son EJEMPLOS hasta que el cliente los confirme (P-02, P-03).
const SEED = [
  {
    id: "full",
    name: "Londres → Ibiza",
    nights: "10 noches · 5 + 5",
    description: "El recorrido completo: Londres, vuelo a Ibiza, alojamiento, traslados y entradas seleccionadas.",
    includes: [
      "5 noches en hotel céntrico de Londres",
      "Vuelo Londres → Ibiza",
      "5 noches en hotel cerca de la playa en Ibiza",
      "Traslados en ambos destinos",
      "Entradas a clubes y open airs seleccionados",
    ],
    priceUsd: 4000,
    featured: true,
    departures: [
      ["full-2027-06-10", "2027-06-10", "2027-06-20", 20],
      ["full-2027-07-08", "2027-07-08", "2027-07-18", 20],
      ["full-2027-08-05", "2027-08-05", "2027-08-15", 20],
    ],
  },
  {
    id: "ibiza",
    name: "Solo Ibiza",
    nights: "6 noches",
    description: "La isla en temporada alta: open airs, atardeceres y las noches más largas del verano.",
    includes: ["6 noches en hotel cerca de la playa", "Traslados aeropuerto y eventos", "Entradas a open airs y clubes de la isla"],
    priceUsd: 2600,
    departures: [
      ["ibiza-2027-06-15", "2027-06-15", "2027-06-21", 16],
      ["ibiza-2027-07-13", "2027-07-13", "2027-07-19", 16],
    ],
  },
  {
    id: "london",
    name: "Solo Londres",
    nights: "5 noches",
    description: "Clubes, cultura y la historia de la escena electrónica europea.",
    includes: ["5 noches en hotel céntrico", "Traslados", "Entradas a clubes y fiestas seleccionadas"],
    priceUsd: 2200,
    departures: [["london-2027-06-10", "2027-06-10", "2027-06-15", 12]],
  },
];

if ((await db.prepare("SELECT COUNT(*) AS n FROM packages").get()).n === 0) {
  const now = nowIso();
  const insPkg = db.prepare(
    `INSERT INTO packages (id, name, nights, description, includes, price_usd_cents, featured, published, sort, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  );
  const insDep = db.prepare(
    "INSERT INTO departures (id, package_id, date, return_date, seats, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)",
  );
  for (const [i, p] of SEED.entries()) {
    await insPkg.run(p.id, p.name, p.nights, p.description, JSON.stringify(p.includes), p.priceUsd * 100, p.featured ? 1 : 0, i, now, now);
    for (const [id, date, ret, seats] of p.departures) await insDep.run(id, p.id, date, ret, seats, now, now);
  }
}

function toPackage(r, deps) {
  return {
    id: r.id,
    name: r.name,
    nights: r.nights,
    description: r.description,
    includes: JSON.parse(r.includes),
    priceUsd: r.price_usd_cents / 100,
    featured: !!r.featured,
    published: !!r.published,
    sort: r.sort,
    departures: deps.map((d) => ({ id: d.id, date: d.date, returnDate: d.return_date, seats: d.seats, published: !!d.published })),
  };
}

// El catálogo se guarda en memoria: solo cambia desde el panel (catalog-admin.js llama a
// loadCatalog después de cada cambio), y así leerlo no requiere ir a la base.
// Si se edita la base a mano (por ejemplo desde Turso), reiniciá el servidor.
let catalog = [];

export async function loadCatalog() {
  const [pkgs, deps] = await Promise.all([
    db.prepare("SELECT * FROM packages ORDER BY sort, created_at").all(),
    db.prepare("SELECT * FROM departures ORDER BY date").all(),
  ]);
  catalog = pkgs.map((p) => toPackage(p, deps.filter((d) => d.package_id === p.id)));
}
await loadCatalog();

const clone = (p) => structuredClone(p);

// publishedOnly: lo que ve la web (paquetes y salidas publicados). Sin él: todo, para el panel y las reservas existentes.
export function getPackages({ publishedOnly = false } = {}) {
  if (!publishedOnly) return catalog.map(clone);
  return catalog
    .filter((p) => p.published)
    .map((p) => ({ ...clone(p), departures: clone(p).departures.filter((d) => d.published) }))
    .filter((p) => p.departures.length);
}

export function getPackage(id) {
  const p = catalog.find((x) => x.id === id);
  return p ? clone(p) : null;
}

export function findDeparture(departureId, { publishedOnly = false } = {}) {
  const pkg = catalog.find((p) => p.departures.some((d) => d.id === departureId));
  if (!pkg) return null;
  const dep = pkg.departures.find((d) => d.id === departureId);
  if (publishedOnly && (!dep.published || !pkg.published)) return null;
  return { pkg: clone(pkg), dep: { ...dep } };
}
