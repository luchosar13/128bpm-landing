// CU-11: el equipo gestiona paquetes y salidas desde el panel.
// Reglas: el cupo no baja de los lugares ocupados; cambiar precio o cupo no toca reservas existentes (RN-29);
// una salida con reservas no se borra (se oculta) ni cambia de fecha; todo cambio queda en la auditoría.
import { db, tx, audit, nowIso, seatsTaken, seatsTakenAll } from "./db.js";
import { getPackages, getPackage, PLAN_OPTIONS, loadCatalog } from "./catalog.js";
import { buildSchedule, payDeadline, todayAR } from "./plan.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function slugify(text) {
  return (
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "paquete"
  );
}

async function uniqueId(table, base) {
  let id = base;
  for (let n = 2; await db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id); n++) id = `${base}-${n}`;
  return id;
}

// Reservas de una salida: las que ocupan lugar y todas las que alguna vez existieron.
async function departureUsage(depId, taken) {
  const r = await db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(status IN ('confirmada', 'completada')) AS active
       FROM bookings WHERE departure_id = ?`,
    )
    .get(depId);
  return { taken: taken ?? (await seatsTaken(depId)), total: r.total, active: r.active ?? 0 };
}

export function registerCatalogAdmin(app, { route, HttpError }) {
  const bad = (msg, field) => new HttpError(400, msg, field ? { fields: { [field]: msg } } : {});

  function parsePackage(b) {
    const name = String(b?.name ?? "").trim();
    const nights = String(b?.nights ?? "").trim();
    const description = String(b?.description ?? "").trim();
    const includes = (Array.isArray(b?.includes) ? b.includes : String(b?.includes ?? "").split("\n"))
      .map((x) => String(x).trim())
      .filter(Boolean);
    const priceUsd = Number(b?.priceUsd);
    const sort = b?.sort === "" || b?.sort == null || !Number.isInteger(Number(b.sort)) ? null : Number(b.sort);
    if (name.length < 2 || name.length > 80) throw bad("El nombre tiene que tener entre 2 y 80 caracteres.", "name");
    if (nights.length > 60) throw bad("La duración es muy larga (máximo 60 caracteres).", "nights");
    if (description.length > 400) throw bad("La descripción es muy larga (máximo 400 caracteres).", "description");
    if (includes.length > 12 || includes.some((x) => x.length > 120))
      throw bad("Hasta 12 ítems en “Qué incluye”, de 120 caracteres como máximo.", "includes");
    if (!Number.isFinite(priceUsd) || priceUsd < 1 || priceUsd > 100000 || Math.round(priceUsd * 100) !== priceUsd * 100)
      throw bad("Ingresá un precio en USD válido (hasta 2 decimales).", "priceUsd");
    return { name, nights, description, includes, priceCents: Math.round(priceUsd * 100), featured: !!b?.featured, published: !!b?.published, sort };
  }

  function parseDeparture(b, { requireFuture }) {
    const date = String(b?.date ?? "");
    const returnDate = String(b?.returnDate ?? "");
    const seats = Number(b?.seats);
    if (!DATE_RE.test(date)) throw bad("Ingresá la fecha de salida.", "date");
    if (!DATE_RE.test(returnDate) || returnDate <= date) throw bad("La vuelta tiene que ser después de la salida.", "returnDate");
    if (!Number.isInteger(seats) || seats < 1 || seats > 500) throw bad("El cupo tiene que ser un número entre 1 y 500.", "seats");
    if (requireFuture && payDeadline(date) < todayAR())
      throw bad(`Con esa fecha no se llega a cobrar: el viaje tiene que quedar pago ${payDeadline(date)}.`, "date");
    return { date, returnDate, seats, published: !!b?.published };
  }

  const actor = (admin) => `equipo:${admin.email}`;

  // Todo el catálogo, con la ocupación de cada salida y los planes posibles hoy.
  app.get(
    "/api/admin/paquetes",
    route(async (_req, res) => {
      const today = todayAR();
      const taken = await seatsTakenAll();
      res.json(
        await Promise.all(
          getPackages().map(async (p) => ({
            ...p,
            departures: await Promise.all(
              p.departures.map(async (d) => ({
                ...d,
                ...(await departureUsage(d.id, taken.get(d.id) ?? 0)),
                past: d.date <= today,
                payBy: payDeadline(d.date),
                maxPlan: Math.max(0, ...PLAN_OPTIONS.filter((n) => buildSchedule(p.priceUsd, n, d.date, today))),
              })),
            ),
          })),
        ),
      );
    }),
  );

  app.post(
    "/api/admin/paquetes",
    route(async (req, res, admin) => {
      const v = parsePackage(req.body);
      const id = await tx(async () => {
        const id = await uniqueId("packages", slugify(v.name));
        const now = nowIso();
        // Sin orden indicado, el paquete nuevo va al final.
        v.sort ??= (await db.prepare("SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM packages").get()).n;
        await db.prepare(
          `INSERT INTO packages (id, name, nights, description, includes, price_usd_cents, featured, published, sort, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, v.name, v.nights, v.description, JSON.stringify(v.includes), v.priceCents, v.featured ? 1 : 0, v.published ? 1 : 0, v.sort, now, now);
        await audit(actor(admin), "catalogo_paquete_creado", { packageId: id, ...v });
        return id;
      });
      await loadCatalog();
      res.json(getPackage(id));
    }),
  );

  app.put(
    "/api/admin/paquetes/:id",
    route(async (req, res, admin) => {
      const v = parsePackage(req.body);
      await tx(async () => {
        const before = getPackage(String(req.params.id));
        if (!before) throw new HttpError(404, "Paquete no encontrado.");
        v.sort ??= before.sort;
        await db.prepare(
          `UPDATE packages SET name = ?, nights = ?, description = ?, includes = ?, price_usd_cents = ?, featured = ?, published = ?, sort = ?, updated_at = ?
           WHERE id = ?`,
        ).run(v.name, v.nights, v.description, JSON.stringify(v.includes), v.priceCents, v.featured ? 1 : 0, v.published ? 1 : 0, v.sort, nowIso(), before.id);
        const { departures, ...antes } = before;
        await audit(actor(admin), "catalogo_paquete_editado", {
          packageId: before.id,
          antes,
          despues: { ...v, priceUsd: v.priceCents / 100 },
          // Las reservas guardan su propio precio: cambiarlo acá no modifica planes existentes (RN-29).
          ...(before.priceUsd * 100 !== v.priceCents && { cambioDePrecio: `${before.priceUsd} → ${v.priceCents / 100}` }),
        });
      });
      await loadCatalog();
      res.json(getPackage(String(req.params.id)));
    }),
  );

  // Solo se borra un paquete que nunca tuvo reservas. Si tuvo, se oculta.
  app.delete(
    "/api/admin/paquetes/:id",
    route(async (req, res, admin) => {
      await tx(async () => {
        const pkg = getPackage(String(req.params.id));
        if (!pkg) throw new HttpError(404, "Paquete no encontrado.");
        if (await db.prepare("SELECT 1 FROM bookings WHERE package_id = ?").get(pkg.id))
          throw new HttpError(409, "Este paquete tiene reservas: no se puede borrar. Despublicalo para que deje de verse.");
        await db.prepare("DELETE FROM departures WHERE package_id = ?").run(pkg.id);
        await db.prepare("DELETE FROM packages WHERE id = ?").run(pkg.id);
        await audit(actor(admin), "catalogo_paquete_eliminado", { packageId: pkg.id, paquete: pkg });
      });
      await loadCatalog();
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/admin/paquetes/:id/salidas",
    route(async (req, res, admin) => {
      const v = parseDeparture(req.body, { requireFuture: true });
      const pkgId = String(req.params.id);
      await tx(async () => {
        if (!getPackage(pkgId)) throw new HttpError(404, "Paquete no encontrado.");
        const id = await uniqueId("departures", `${pkgId}-${v.date}`);
        const now = nowIso();
        await db.prepare(
          "INSERT INTO departures (id, package_id, date, return_date, seats, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ).run(id, pkgId, v.date, v.returnDate, v.seats, v.published ? 1 : 0, now, now);
        await audit(actor(admin), "catalogo_salida_creada", { packageId: pkgId, departureId: id, ...v });
      });
      await loadCatalog();
      res.json(getPackage(pkgId));
    }),
  );

  app.put(
    "/api/admin/salidas/:id",
    route(async (req, res, admin) => {
      const depId = String(req.params.id);
      const before = await db.prepare("SELECT * FROM departures WHERE id = ?").get(depId);
      if (!before) throw new HttpError(404, "Salida no encontrada.");
      const v = parseDeparture(req.body, { requireFuture: req.body?.date !== before.date });
      await tx(async () => {
        const usage = await departureUsage(depId);
        if (v.seats < usage.taken)
          throw bad(`Hay ${usage.taken} lugares ocupados: el cupo no puede ser menor.`, "seats");
        // Mover la fecha cambiaría vencimientos y la fecha límite de planes ya acordados.
        if (v.date !== before.date && (usage.active > 0 || usage.taken > 0))
          throw bad("La salida tiene reservas: no se puede cambiar la fecha. Creá otra salida y movelas.", "date");
        await db.prepare("UPDATE departures SET date = ?, return_date = ?, seats = ?, published = ?, updated_at = ? WHERE id = ?").run(
          v.date, v.returnDate, v.seats, v.published ? 1 : 0, nowIso(), depId,
        );
        await audit(actor(admin), "catalogo_salida_editada", {
          packageId: before.package_id,
          departureId: depId,
          antes: { date: before.date, returnDate: before.return_date, seats: before.seats, published: !!before.published },
          despues: v,
        });
      });
      await loadCatalog();
      res.json(getPackage(before.package_id));
    }),
  );

  app.delete(
    "/api/admin/salidas/:id",
    route(async (req, res, admin) => {
      const depId = String(req.params.id);
      const dep = await db.prepare("SELECT * FROM departures WHERE id = ?").get(depId);
      if (!dep) throw new HttpError(404, "Salida no encontrada.");
      await tx(async () => {
        if ((await departureUsage(depId)).total > 0)
          throw new HttpError(409, "Esta salida tiene reservas: no se puede borrar. Ocultala para que deje de verse.");
        await db.prepare("DELETE FROM departures WHERE id = ?").run(depId);
        await audit(actor(admin), "catalogo_salida_eliminada", { packageId: dep.package_id, departureId: depId, salida: dep });
      });
      await loadCatalog();
      res.json(getPackage(dep.package_id));
    }),
  );
}
