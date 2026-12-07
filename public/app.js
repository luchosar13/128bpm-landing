import { usd, ars, rateFmt, date, dateTime, toArs, el, api } from "/fmt.js";

const $ = (s) => document.querySelector(s);
const form = $("#form");
const selPkg = $("#f-paquete");
const selDep = $("#f-salida");
const plansBox = $("#plans");

let catalog;
try {
  catalog = await api("/api/catalog");
} catch {
  $("#packs").textContent = "No pudimos cargar los paquetes. Recargá la página.";
  $("#form-error").textContent = "La reserva online no está disponible en este momento. Probá de nuevo en unos minutos.";
  $("#submit").disabled = true;
  throw new Error("catalog");
}
const { rate, packages } = catalog;
const PLAN_LABEL = (n) => (n === 1 ? "Pago único" : `${n} cuotas`);

/* ---------- Cotización ---------- */
if (rate) {
  $("#rate").textContent = `$ ${rateFmt(rate.sell)}`;
  $("#rate-meta").textContent = `Banco Nación · actualizado ${dateTime(rate.updatedAt)}. Es orientativa: el monto final se calcula al pagar.`;
  const full = packages.find((p) => p.featured) ?? packages[0];
  const cuota = full.priceUsd / 6;
  $("#example").replaceChildren(
    el("div", {}, el("span", { class: "muted" }, `Ejemplo: ${full.name}`), el("span", {}, usd(full.priceUsd))),
    el("div", {}, el("span", { class: "muted" }, "6 cuotas de"), el("span", {}, usd(cuota))),
    el("div", {}, el("span", { class: "muted" }, "Cada cuota, pagada hoy"), el("strong", {}, ars(toArs(cuota, rate.sell)))),
  );
} else {
  $("#rate-meta").textContent = "No pudimos consultar la cotización ahora. La calculamos al momento de pagar.";
}

/* ---------- Paquetes ---------- */
const bestPlan = (dep) => dep.plans.filter((p) => p.available).at(-1);
$("#packs").replaceChildren(
  ...packages.map((pkg) => {
    const open = pkg.departures.filter((d) => d.seatsLeft > 0);
    const max = Math.max(0, ...open.map((d) => bestPlan(d)?.count ?? 0));
    return el(
      "article",
      { class: `pack${pkg.featured ? " featured" : ""}` },
      pkg.featured && el("span", { class: "badge" }, "Destacado"),
      el("h3", { class: "d" }, pkg.name),
      el("span", { class: "muted small" }, pkg.nights),
      el("p", {}, pkg.description),
      el("ul", { class: "inc" }, pkg.includes.map((i) => el("li", {}, i))),
      el(
        "div",
        { class: "price tabular" },
        el("b", {}, usd(pkg.priceUsd)),
        el("span", {}, max > 1 ? `o hasta ${max} cuotas de ${usd(pkg.priceUsd / max)} sin interés` : "por persona"),
      ),
      el(
        "ul",
        { class: "deps", "aria-label": "Salidas" },
        pkg.departures.map((d) => {
          const out = d.seatsLeft === 0;
          return el(
            "li",
            { class: out ? "out" : "" },
            el("span", {}, `${date(d.date)} → ${date(d.returnDate)}`),
            el("span", { class: "left" }, out ? "Agotada" : d.seatsLeft === 1 ? "Queda 1 lugar" : `Quedan ${d.seatsLeft} lugares`),
            el("span", { class: "meter", "aria-hidden": "true" }, el("i", { style: `width:${((d.seats - d.seatsLeft) / d.seats) * 100}%` })),
          );
        }),
      ),
      el(
        "a",
        {
          class: `btn ${pkg.featured ? "btn-primary" : "btn-ghost"}`,
          href: "#reserva",
          "aria-disabled": open.length ? false : "true",
          onclick: () => pick(pkg.id),
        },
        open.length ? "Reservar" : "Agotado",
      ),
    );
  }),
);

/* ---------- Formulario ---------- */
const bookable = packages.filter((p) => p.departures.some((d) => d.seatsLeft > 0));
selPkg.replaceChildren(
  el("option", { value: "" }, "Elegí un paquete"),
  ...bookable.map((p) => el("option", { value: p.id }, `${p.name} · ${usd(p.priceUsd)}`)),
);

function pick(pkgId) {
  selPkg.value = pkgId;
  fillDepartures();
}

function currentPkg() {
  return packages.find((p) => p.id === selPkg.value);
}
function currentDep() {
  return currentPkg()?.departures.find((d) => d.id === selDep.value);
}

function fillDepartures() {
  const pkg = currentPkg();
  if (!pkg) {
    selDep.replaceChildren(el("option", { value: "" }, "Primero elegí un paquete"));
    selDep.disabled = true;
  } else {
    selDep.disabled = false;
    const deps = pkg.departures.filter((d) => d.seatsLeft > 0);
    selDep.replaceChildren(
      ...(deps.length > 1 ? [el("option", { value: "" }, "Elegí una fecha")] : []),
      ...deps.map((d) =>
        el("option", { value: d.id }, `${date(d.date)} · ${d.seatsLeft === 1 ? "queda 1 lugar" : `${d.seatsLeft} lugares`}`),
      ),
    );
  }
  fillPlans();
}

const CARD = "tarjeta";
const SUBMIT_LABEL = { cuotas: "Pagar la cuota 1 con Mercado Pago", tarjeta: "Pagar con tarjeta en cuotas" };
const selectedPlan = () => form.querySelector('input[name="cuotas"]:checked')?.value;

function fillPlans() {
  const pkg = currentPkg();
  const dep = currentDep();
  const prev = form.cuotas?.value;
  const plans = dep?.plans ?? [1, 3, 6, 9].map((count) => ({ count, available: false }));
  // Pagar el total con tarjeta: disponible siempre que la salida admita el pago único.
  const cardAvailable = !!dep?.plans.find((p) => p.count === 1 && p.available);
  const someUnavailable = !!dep?.plans.some((p) => !p.available);
  plansBox.replaceChildren(
    ...plans.map((p) => {
      const each = pkg && p.available ? usd(p.schedule[0].amountUsd) : "";
      return el(
        "label",
        { class: "plan-opt" },
        el("input", { type: "radio", name: "cuotas", value: p.count, disabled: !p.available, required: true }),
        el(
          "span",
          {},
          el("b", {}, PLAN_LABEL(p.count)),
          el("small", {}, dep ? (p.available ? (p.count === 1 ? each : `de ${usd(pkg.priceUsd / p.count)}`) : "No llega a tiempo") : "—"),
        ),
      );
    }),
    el(
      "label",
      { class: "plan-opt wide" },
      el("input", { type: "radio", name: "cuotas", value: CARD, disabled: !cardAvailable, required: true }),
      el(
        "span",
        {},
        el("b", {}, "Tarjeta de crédito en cuotas, con interés"),
        el(
          "small",
          {},
          someUnavailable ? "¿Querés más cuotas de las que llegan a tiempo? " : "",
          `Pagás el total hoy con tu tarjeta de crédito, en hasta ${catalog.cardMaxInstallments} cuotas según tu tarjeta. El interés lo cobra la tarjeta y lo ves en Mercado Pago antes de confirmar.`,
        ),
      ),
    ),
  );
  const keep = [...form.querySelectorAll('input[name="cuotas"]')].find((i) => i.value === prev && !i.disabled);
  if (keep) keep.checked = true;
  renderSummary();
}

function renderSummary() {
  const pkg = currentPkg();
  const dep = currentDep();
  const card = selectedPlan() === CARD;
  const count = card ? 1 : Number(selectedPlan());
  const plan = dep?.plans.find((p) => p.count === count && p.available);
  $("#submit").textContent = card ? SUBMIT_LABEL.tarjeta : SUBMIT_LABEL.cuotas;
  $("#today-label").textContent = card ? "Hoy pagás el total" : count === 1 ? "Hoy pagás el total" : "Hoy pagás la cuota 1";

  $("#sum-title").textContent = pkg ? pkg.name : "Elegí tu viaje";
  const rows = [];
  if (pkg) rows.push(["Precio por persona", usd(pkg.priceUsd)]);
  if (dep) rows.push(["Salida", `${date(dep.date)} → ${date(dep.returnDate)}`], ["Pago completo antes del", date(dep.payBy)]);
  if (plan) rows.push(["Plan", card ? "Tarjeta de crédito en cuotas" : count === 1 ? "Pago único" : `${count} cuotas de ${usd(pkg.priceUsd / count)}`]);
  $("#sum-rows").replaceChildren(...rows.map(([k, v]) => el("div", {}, el("span", { class: "muted" }, k), el("span", {}, v))));

  const today = $("#today");
  if (plan) {
    const first = plan.schedule[0].amountUsd;
    today.hidden = false;
    $("#today-ars").textContent = rate ? `≈ ${ars(toArs(first, rate.sell))}` : usd(first);
    $("#today-usd").textContent = rate
      ? `${usd(first)} × $ ${rateFmt(rate.sell)} (BNA vendedor). El monto exacto se fija al crear el pago y vale ${catalog.paymentWindowMinutes} minutos.${card ? " En Mercado Pago elegís en cuántas cuotas de tu tarjeta pagarlo, con el interés que cobre tu tarjeta." : ""}`
      : `${usd(first)}, en pesos al dólar BNA del momento del pago.${card ? " En Mercado Pago elegís en cuántas cuotas de tu tarjeta pagarlo." : ""}`;
    $("#sched").replaceChildren(
      ...(count > 1
        ? plan.schedule.map((s) =>
            el("li", {}, el("span", {}, `Cuota ${s.number} · ${s.number === 1 ? "hoy" : date(s.dueDate)}`), el("span", {}, usd(s.amountUsd))),
          )
        : []),
    );
  } else {
    today.hidden = true;
    $("#sched").replaceChildren();
  }
}

selPkg.addEventListener("change", fillDepartures);
selDep.addEventListener("change", fillPlans);
plansBox.addEventListener("change", renderSummary);
fillDepartures();

/* ---------- Validación y envío ---------- */
const FIELDS = ["nombre", "apellido", "email", "telefono", "paquete", "salida", "cuotas", "terms"];
function setError(name, msg) {
  const e = $(`#e-${name}`);
  if (e) e.textContent = msg || "";
  const input = form.elements[name];
  if (input && !(input instanceof RadioNodeList)) input.setAttribute("aria-invalid", msg ? "true" : "false");
}

function validate() {
  const v = Object.fromEntries(new FormData(form));
  const errs = {};
  const nameRe = /^[\p{L}][\p{L}' -]{0,59}$/u;
  if (!nameRe.test((v.nombre ?? "").trim())) errs.nombre = "Completá tu nombre (solo letras).";
  if (!nameRe.test((v.apellido ?? "").trim())) errs.apellido = "Completá tu apellido (solo letras).";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((v.email ?? "").trim())) errs.email = "Revisá el email, por ejemplo nombre@email.com.";
  if (!/^\+?[0-9][0-9 ()-]{7,24}$/.test((v.telefono ?? "").trim())) errs.telefono = "Ingresalo con código de país, por ejemplo +54 9 11 1234 5678.";
  if (!v.paquete) errs.paquete = "Elegí un paquete.";
  if (!v.salida) errs.salida = "Elegí una fecha de salida.";
  if (!v.cuotas) errs.cuotas = "Elegí un plan.";
  if (!$("#f-terms").checked) errs.terms = "Necesitamos que aceptes los términos para reservar.";
  return { v, errs };
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { v, errs } = validate();
  FIELDS.forEach((f) => setError(f, errs[f]));
  const alert = $("#form-error");
  alert.className = "alert";
  if (Object.keys(errs).length) {
    alert.textContent = `Revisá ${Object.keys(errs).length === 1 ? "1 campo" : `${Object.keys(errs).length} campos`} antes de seguir.`;
    alert.focus();
    return;
  }
  alert.textContent = "";
  const btn = $("#submit");
  btn.disabled = true;
  btn.textContent = "Reservando tu lugar…";
  try {
    const res = await api("/api/reservas", {
      nombre: v.nombre.trim(),
      apellido: v.apellido.trim(),
      email: v.email.trim(),
      telefono: v.telefono.trim(),
      salida: v.salida,
      cuotas: v.cuotas === CARD ? CARD : Number(v.cuotas),
      terms: true,
      web: v.web,
    });
    btn.textContent = "Abriendo Mercado Pago…";
    location.href = res.checkoutUrl;
  } catch (err) {
    for (const [f, m] of Object.entries(err.data?.fields ?? {})) setError(f, m);
    alert.replaceChildren(err.message);
    if (err.data?.login) alert.append(" ", el("a", { href: "/cuenta.html" }, "Ir a mi cuenta"));
    alert.focus();
    btn.disabled = false;
    btn.textContent = v.cuotas === CARD ? SUBMIT_LABEL.tarjeta : SUBMIT_LABEL.cuotas;
  }
});
