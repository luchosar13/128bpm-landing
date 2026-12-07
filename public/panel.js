import { usd, ars, rateFmt, date, dateTime, toArs, el, api } from "/fmt.js";

const root = document.getElementById("root");
const dlg = document.getElementById("dlg");
const show = (...n) => root.replaceChildren(...n);
const panel = (...c) => el("section", { class: "panel" }, ...c);
const todayAR = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

const STATUS = {
  pendiente_pago: ["Pagando cuota 1", "status-warn"],
  confirmada: ["Confirmada", "status-ok"],
  completada: ["Completada", "status-ok"],
  cancelada: ["Cancelada", "status-bad"],
  vencida: ["No pagó", ""],
};
const INST = { pagada: ["Pagada", "status-ok"], en_proceso: ["En proceso", "status-warn"], impaga: ["Pendiente", ""] };
const EVENTS = {
  reserva_creada: "Reserva creada en la web",
  reserva_creada_en_local: "Reserva creada en el local",
  pago_iniciado: "Inició un pago en Mercado Pago",
  pago_acreditado: "Mercado Pago acreditó un pago",
  notificacion_mp: "Llegó una notificación de Mercado Pago",
  pago_no_aprobado: "Mercado Pago no aprobó un pago",
  pago_manual_registrado: "Pago registrado por el equipo",
  pago_anulado: "Pago anulado",
  cuenta_creada: "Cuenta del viajero creada",
  acceso_reenviado: "Enlace de acceso reenviado",
  recordatorio_enviado: "Recordatorio de cuota enviado",
  reserva_cancelada: "Reserva cancelada",
  reserva_vencida: "Venció el plazo para pagar la cuota 1",
  alerta_pago_tras_vencimiento: "Pagó después de que se liberó el lugar: revisar cupo",
  alerta_pago_duplicado: "Entró un pago para una cuota ya paga: decidir reintegro",
  alerta_pago_mp_abierto: "Se cargó un pago con un pago de Mercado Pago abierto para la misma cuota",
  alerta_monto_distinto: "El monto de Mercado Pago no coincide",
  alerta_referencia_distinta: "La referencia de Mercado Pago no coincide",
  alerta_firma_invalida: "Notificación con firma inválida",
  alerta_orden_requiere_accion: "Mercado Pago dejó una orden esperando una acción: revisarla en Mercado Pago",
  fx_fallback: "La cotización no respondió: se usó el último valor guardado",
  fx_unavailable: "Sin cotización disponible: no se pudo cobrar",
  catalogo_paquete_creado: "Paquete creado",
  catalogo_paquete_editado: "Paquete editado",
  catalogo_paquete_eliminado: "Paquete eliminado",
  catalogo_salida_creada: "Salida creada",
  catalogo_salida_editada: "Salida editada",
  catalogo_salida_eliminada: "Salida eliminada",
};
const pill = ([label, cls]) => el("span", { class: `pill ${cls}` }, label);
const bookingPill = (b) => (b.late ? pill(["Con atraso", "status-bad"]) : pill(STATUS[b.status] ?? [b.status, ""]));
const amount = (p) => (p.currency === "USD" ? usd(p.amount) : ars(p.amount));

let me;
let catalog;

/* ---------------- Sesión ---------------- */

function loginView() {
  document.getElementById("tabs").hidden = true;
  document.getElementById("who").replaceChildren();
  const err = el("div", { class: "alert", role: "alert" });
  const form = el(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        try {
          await api("/api/admin/login", Object.fromEntries(new FormData(form)));
          start();
        } catch (ex) {
          err.textContent = ex.message;
        }
      },
    },
    err,
    el("div", { class: "f" }, el("label", { for: "le" }, "Email"), el("input", { id: "le", name: "email", type: "email", autocomplete: "username", required: true })),
    el("div", { class: "f" }, el("label", { for: "lp" }, "Contraseña"), el("input", { id: "lp", name: "password", type: "password", autocomplete: "current-password", required: true })),
    el("button", { class: "btn btn-primary btn-block", type: "submit" }, "Entrar"),
  );
  show(el("section", { class: "panel", style: "max-width:440px;margin:0 auto;width:100%" }, el("span", { class: "lbl" }, "Equipo 128BPM"), el("h1", { class: "d" }, "Panel"), form));
}

async function start() {
  try {
    me = await api("/api/admin/me");
  } catch {
    return loginView();
  }
  document.getElementById("tabs").hidden = false;
  document.getElementById("who").replaceChildren(
    el("span", { class: "muted small" }, me.name),
    el("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: async () => { await api("/api/admin/logout", {}); loginView(); } }, "Salir"),
  );
  route();
}

/* ---------------- Rutas ---------------- */

async function route() {
  const [view, arg] = (location.hash.slice(1) || "resumen").split("/");
  for (const a of document.querySelectorAll("#tabs a")) {
    const target = a.getAttribute("href").slice(1);
    a.toggleAttribute("aria-current", target === view || (view === "reserva" && target === "reservas"));
    if (a.hasAttribute("aria-current")) a.setAttribute("aria-current", "page");
  }
  try {
    if (view === "reservas") await reservasView();
    else if (view === "reserva") await reservaView(decodeURIComponent(arg ?? ""));
    else if (view === "nueva") await nuevaView();
    else if (view === "alertas") await alertasView();
    else if (view === "paquetes") await paquetesView();
    else await resumenView();
  } catch (ex) {
    if (ex.status === 401) return loginView();
    show(panel(el("h1", { class: "d" }, "Algo salió mal"), el("p", {}, ex.message)));
  }
}
window.addEventListener("hashchange", () => me && route());

/* ---------------- Resumen ---------------- */

async function resumenView() {
  const r = await api("/api/admin/resumen");
  const totals = {};
  for (const c of r.collected) totals[c.currency] = (totals[c.currency] ?? 0) + c.total;
  const totalUsd = r.collected.reduce((s, c) => s + c.usd, 0);

  const tiles = el(
    "div",
    { class: "tiles" },
    el("div", { class: "tile" }, el("span", {}, "Dólar BNA vendedor"), el("b", {}, r.rate ? `$ ${rateFmt(r.rate.sell)}` : "Sin dato"), el("span", {}, r.rate ? `Actualizado ${dateTime(r.rate.updatedAt)}` : "La fuente no responde")),
    el("div", { class: "tile" }, el("span", {}, "Cobrado este mes"), el("b", {}, usd(Math.round(totalUsd * 100) / 100)), el("span", {}, `${ars(totals.ARS ?? 0)} en pesos · ${usd(totals.USD ?? 0)} en dólares`)),
    el("a", { class: "tile", href: "#reservas", style: "text-decoration:none;color:inherit", onclick: () => (filters.estado = "atraso") }, el("span", {}, "Reservas con atraso"), el("b", { class: r.late.length ? "status-bad" : "" }, String(r.late.length)), el("span", {}, `Cuota impaga hace más de 5 días`)),
    el("a", { class: "tile", href: "#alertas", style: "text-decoration:none;color:inherit" }, el("span", {}, "Alertas (7 días)"), el("b", { class: r.alertsLast7Days ? "status-warn" : "" }, String(r.alertsLast7Days)), el("span", {}, "Pagos a revisar y avisos del sistema")),
  );

  const occ = el(
    "div",
    { class: "occ" },
    r.departures.map((d) => {
      const pct = (n) => `${(n / d.seats) * 100}%`;
      return el(
        "div",
        { class: "occ-row" },
        el("span", {}, el("strong", {}, d.packageName), el("br"), el("span", { class: "muted small" }, date(d.date))),
        el("div", { class: "bar", role: "img", "aria-label": `${d.taken} de ${d.seats} lugares ocupados` },
          el("i", { class: "c1", style: `width:${pct(d.completed)}` }),
          el("i", { class: "c2", style: `width:${pct(d.confirmed)}` }),
          el("i", { class: "c3", style: `width:${pct(d.paying)}` })),
        el("span", { class: "tabular" }, `${d.taken} / ${d.seats}`),
      );
    }),
  );

  const lateTable = r.late.length
    ? reservasTable(r.late)
    : el("p", { class: "muted", style: "margin:0" }, "No hay cuotas atrasadas.");

  show(
    el("h1", { class: "d" }, "Resumen"),
    tiles,
    panel(
      el("h2", { class: "d" }, "Ocupación por salida"),
      el("div", { class: "legend" }, el("span", { style: "--c:var(--cian)" }, "Pago completo"), el("span", { style: "--c:var(--turq)" }, "Confirmada, pagando cuotas"), el("span", { style: "--c:var(--alerta)" }, "Pagando la cuota 1 ahora")),
      occ,
    ),
    panel(el("h2", { class: "d" }, "Reservas con atraso"), lateTable),
  );
}

/* ---------------- Reservas ---------------- */

const filters = { estado: "activas", salida: "", q: "" };

function reservasTable(rows) {
  if (!rows.length) return el("p", { class: "empty" }, "No hay reservas con esos filtros.");
  return el(
    "div",
    { class: "tblw" },
    el(
      "table",
      { class: "click" },
      el("thead", {}, el("tr", {}, ["Reserva", "Viajero", "Paquete y salida", "Estado", "Pagado", "Próximo vto."].map((h, i) => el("th", { class: i === 4 ? "num" : "" }, h)))),
      el(
        "tbody",
        {},
        rows.map((b) =>
          el(
            "tr",
            { onclick: () => (location.hash = `reserva/${b.id}`) },
            el("td", {}, el("a", { class: "rowlink", href: `#reserva/${b.id}` }, b.id), el("br"), el("span", { class: "muted small" }, b.source === "local" ? "Local" : "Web")),
            el("td", {}, `${b.firstName} ${b.lastName}`, el("br"), el("span", { class: "muted small" }, b.email)),
            el("td", {}, b.packageName, el("br"), el("span", { class: "muted small" }, date(b.departureDate))),
            el("td", {}, bookingPill(b)),
            el("td", { class: "num" }, `${usd(b.paidUsd)} / ${usd(b.priceUsd)}`, el("br"), el("span", { class: "muted small" }, b.paymentMode === "tarjeta" ? "Tarjeta en cuotas" : `${b.paidCount} de ${b.planCount} cuotas`)),
            el("td", {}, b.nextDue ? date(b.nextDue) : "—"),
          ),
        ),
      ),
    ),
  );
}

async function loadCatalog() {
  catalog ??= await api("/api/admin/catalogo");
  return catalog;
}

async function reservasView() {
  const cat = await loadCatalog();
  const results = el("div", {}, el("div", { class: "spinner" }));
  const salidaOpts = cat.flatMap((p) => p.departures.map((d) => [d.id, `${p.name} · ${date(d.date)}`]));
  const exportLink = (tipo, label) =>
    el("a", { class: "btn btn-ghost btn-sm", href: `/api/admin/export?tipo=${tipo}&salida=${encodeURIComponent(filters.salida)}`, download: "" }, label);
  const exports = el("div", { class: "btns" });

  let timer;
  async function refresh() {
    const qs = new URLSearchParams(filters).toString();
    results.replaceChildren(reservasTable(await api(`/api/admin/reservas?${qs}`)));
    exports.replaceChildren(exportLink("pasajeros", "Descargar pasajeros"), exportLink("cobranzas", "Descargar cobranzas"));
  }
  const select = (id, label, key, options) =>
    el("div", { class: "f" }, el("label", { for: id }, label),
      el("select", { id, onchange: (e) => { filters[key] = e.target.value; refresh(); } },
        options.map(([v, t]) => el("option", { value: v, selected: filters[key] === v }, t))));

  show(
    el("div", { class: "detail-head" }, el("h1", { class: "d" }, "Reservas"), exports),
    el(
      "div",
      { class: "toolbar" },
      el("div", { class: "f grow" }, el("label", { for: "fq" }, "Buscar"),
        el("input", { id: "fq", type: "search", value: filters.q, placeholder: "Nombre, email, teléfono o código", oninput: (e) => { filters.q = e.target.value; clearTimeout(timer); timer = setTimeout(refresh, 250); } })),
      select("fe", "Estado", "estado", [["activas", "Activas"], ["atraso", "Con atraso"], ["confirmada", "Confirmadas"], ["completada", "Completadas"], ["pendiente_pago", "Pagando cuota 1"], ["cancelada", "Canceladas"], ["vencida", "No pagaron"], ["todas", "Todas"]]),
      select("fs", "Salida", "salida", [["", "Todas las salidas"], ...salidaOpts]),
    ),
    results,
  );
  refresh();
}

/* ---------------- Detalle de una reserva ---------------- */

async function reservaView(id) {
  render(await api(`/api/admin/reservas/${encodeURIComponent(id)}`));
}

function render(b) {
  const next = b.installments.find((i) => i.status !== "pagada");
  const canPay = ["confirmada", "pendiente_pago", "vencida"].includes(b.status) && next;
  const actions = el(
    "div",
    { class: "btns" },
    canPay && el("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => payDialog(b, next) }, `Registrar pago cuota ${next.number}`),
    b.account.exists && el("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: (e) => resendAccess(b, e.currentTarget) }, b.account.hasPassword ? "Enviar enlace de contraseña" : "Reenviar acceso"),
    !["cancelada", "vencida"].includes(b.status) && el("button", { class: "btn btn-danger btn-sm", type: "button", onclick: () => cancelDialog(b) }, "Cancelar reserva"),
  );

  const cuotas = el(
    "div",
    { class: "tblw" },
    el(
      "table",
      {},
      el("thead", {}, el("tr", {}, el("th", {}, "Cuota"), el("th", {}, "Vence"), el("th", { class: "num" }, "USD"), el("th", {}, "Estado"), el("th", {}, "Pagada"))),
      el(
        "tbody",
        {},
        b.installments.map((i) => {
          const late = i.status !== "pagada" && i.dueDate < todayAR();
          return el(
            "tr",
            { class: next && i.number === next.number ? "next" : "" },
            el("td", {}, String(i.number)),
            el("td", {}, date(i.dueDate), late ? el("span", { class: "status-bad small" }, " · vencida") : ""),
            el("td", { class: "num" }, usd(i.usd)),
            el("td", {}, pill(INST[i.status] ?? [i.status, ""])),
            el("td", {}, i.paidAt ? date(i.paidAt) : "—"),
          );
        }),
      ),
    ),
  );

  const pagos = b.payments.length
    ? el(
        "div",
        { class: "tblw" },
        el(
          "table",
          {},
          el("thead", {}, el("tr", {}, el("th", {}, "Pagado el"), el("th", {}, "Cuota"), el("th", {}, "Medio"), el("th", { class: "num" }, "Monto"), el("th", {}, "Estado"), el("th", {}, ""))),
          el(
            "tbody",
            {},
            b.payments.map((p) =>
              el(
                "tr",
                {},
                el("td", {}, p.paidAt ? date(p.paidAt) : dateTime(p.createdAt), p.registeredBy && p.processedAt ? el("span", { class: "muted small" }, el("br"), `cargado ${dateTime(p.processedAt)}`) : ""),
                el("td", {}, String(p.cuota)),
                el("td", {}, p.channelLabel, el("br"), el("span", { class: "muted small" }, p.registeredBy ? `Cargó ${p.registeredBy}` : p.mpOrderId ?? "")),
                el("td", { class: "num" }, amount(p), el("br"), el("span", { class: "muted small" }, p.fx ? `${usd(p.usd)} a $ ${rateFmt(p.fx)}` : usd(p.usd))),
                el(
                  "td",
                  {},
                  p.status === "aprobado" ? pill(["Aprobado", "status-ok"])
                    : p.status === "anulado" ? el("span", {}, pill(["Anulado", "status-bad"]), el("br"), el("span", { class: "muted small" }, `${p.voidReason} (${p.voidedBy})`))
                    : pill([p.expired ? "Venció sin pagar" : "Esperando a Mercado Pago", p.expired ? "" : "status-warn"]),
                  p.note ? el("span", { class: "muted small" }, el("br"), p.note) : "",
                ),
                el("td", {}, p.status === "aprobado" && p.channel !== "mercadopago" ? el("button", { class: "btn btn-danger btn-sm", type: "button", onclick: () => voidDialog(b, p) }, "Anular") : ""),
              ),
            ),
          ),
        ),
      )
    : el("p", { class: "muted", style: "margin:0" }, "Todavía no hay pagos.");

  const pct = Math.round((b.paidUsd / b.priceUsd) * 100);
  show(
    el("a", { href: "#reservas", class: "small" }, "← Reservas"),
    panel(
      el(
        "div",
        { class: "detail-head" },
        el("div", { style: "display:grid;gap:6px" }, el("span", { class: "lbl" }, `Reserva ${b.id} · ${b.source === "local" ? "Local" : "Web"}`), el("h1", { class: "d" }, `${b.firstName} ${b.lastName}`), el("div", {}, bookingPill(b))),
        actions,
      ),
      el(
        "div",
        { class: "cols2" },
        el("dl", { class: "kv" },
          el("dt", {}, "Email"), el("dd", {}, el("a", { href: `mailto:${b.email}` }, b.email)),
          el("dt", {}, "WhatsApp"), el("dd", {}, el("a", { href: `https://wa.me/${b.phone.replace(/\D/g, "")}`, target: "_blank", rel: "noopener" }, b.phone)),
          el("dt", {}, "Cuenta"), el("dd", {}, !b.account.exists ? "Se crea con el primer pago" : b.account.hasPassword ? `Activa desde ${date(b.account.activatedAt)}` : "Creada, sin contraseña todavía"),
          el("dt", {}, "Creada"), el("dd", {}, dateTime(b.createdAt)),
          b.cancelReason && el("dt", {}, "Cancelación"), b.cancelReason && el("dd", {}, `${b.cancelReason} (${date(b.cancelledAt)})`)),
        el("dl", { class: "kv" },
          el("dt", {}, "Paquete"), el("dd", {}, b.packageName),
          el("dt", {}, "Salida"), el("dd", {}, `${date(b.departureDate)} → ${date(b.returnDate)}`),
          el("dt", {}, "Plan"), el("dd", {}, b.planLabel),
          el("dt", {}, "Pagar antes del"), el("dd", {}, date(b.payBy))),
      ),
      el("div", { style: "display:grid;gap:8px" },
        el("div", { class: "tabular", style: "display:flex;justify-content:space-between;gap:12px" }, el("span", {}, `Pagado ${usd(b.paidUsd)} de ${usd(b.priceUsd)}`), el("span", { class: "muted" }, `Saldo ${usd(Math.round((b.priceUsd - b.paidUsd) * 100) / 100)}`)),
        el("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "Avance del pago" }, el("i", { style: `width:${pct}%` }))),
    ),
    panel(el("h2", { class: "d" }, "Cuotas"), cuotas),
    panel(el("h2", { class: "d" }, "Pagos"), pagos),
    panel(
      el("h2", { class: "d" }, "Historial"),
      el("ol", { class: "timeline" }, b.history.map((h) =>
        el("li", {}, el("time", { datetime: h.at }, dateTime(h.at)),
          el("span", {}, EVENTS[h.event] ?? h.event, el("br"), el("span", { class: "muted small" }, [h.actor.replace(/^equipo:/, ""), h.data?.motivo, h.data?.cuota && `cuota ${h.data.cuota}`].filter(Boolean).join(" · ")))))),
    ),
  );
}

async function resendAccess(b, btn) {
  btn.disabled = true;
  try {
    await api(`/api/admin/reservas/${b.id}/reenviar-acceso`, {});
    btn.textContent = "Enviado";
  } catch (ex) {
    alert(ex.message);
    btn.disabled = false;
  }
}

/* ---------------- Diálogos ---------------- */

function openDialog(title, body, submitLabel, onSubmit, { danger = false } = {}) {
  const err = el("div", { class: "alert", role: "alert" });
  const btn = el("button", { class: `btn ${danger ? "btn-danger" : "btn-primary"}`, type: "submit" }, submitLabel);
  const form = el(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        btn.disabled = true;
        try {
          await onSubmit(new FormData(form));
          dlg.close();
        } catch (ex) {
          err.textContent = ex.message;
          const field = Object.keys(ex.data?.fields ?? {})[0];
          form.querySelector(`[name="${field}"]`)?.focus();
        }
        btn.disabled = false;
      },
    },
    el("h2", { class: "d", id: "dlg-title" }, title),
    err,
    ...body,
    el("div", { class: "btns", style: "justify-content:flex-end" }, el("button", { class: "btn btn-ghost", type: "button", onclick: () => dlg.close() }, "Volver"), btn),
  );
  dlg.replaceChildren(form);
  dlg.showModal();
  return form;
}

// Campos de un pago manual. Calcula en vivo cuánto cobrar en pesos con la cotización cargada.
function paymentFields(cuotaUsd, rate) {
  const total = el("b", {}, "—");
  const hint = el("span", { class: "small muted" });
  const fxInput = el("input", { id: "pfx", name: "cotizacion", type: "number", step: "0.01", min: "1", inputmode: "decimal", value: rate?.sell ?? "" });
  const fxField = el("div", { class: "f" }, el("label", { for: "pfx" }, "Cotización ", el("small", {}, "BNA vendedor de hoy, editable")), fxInput);
  const seg = (name, opts, checked) =>
    el("div", { class: "seg", role: "radiogroup" }, opts.map(([v, t]) => el("label", {}, el("input", { type: "radio", name, value: v, checked: v === checked }), el("span", {}, t))));
  const wrap = el(
    "div",
    { style: "display:grid;gap:16px" },
    el("fieldset", { class: "f" }, el("legend", {}, "Medio"), seg("medio", [["efectivo", "Efectivo en el local"], ["transferencia", "Transferencia"]], "efectivo")),
    el("fieldset", { class: "f" }, el("legend", {}, "Moneda"), seg("moneda", [["ARS", "Pesos"], ["USD", "Dólares"]], "ARS")),
    fxField,
    el("div", { class: "calc", "aria-live": "polite" }, el("span", { class: "small muted" }, "Cobrar"), total, hint),
    el("div", { class: "two" },
      el("div", { class: "f" }, el("label", { for: "pfe" }, "Fecha del pago"), el("input", { id: "pfe", name: "fecha", type: "date", max: todayAR(), value: todayAR(), required: true })),
      el("div", { class: "f" }, el("label", { for: "pno" }, "Comprobante o nota ", el("small", {}, "opcional")), el("input", { id: "pno", name: "nota", maxlength: 200 }))),
  );
  const update = () => {
    const moneda = wrap.querySelector('input[name="moneda"]:checked').value;
    fxField.hidden = moneda === "USD";
    if (moneda === "USD") {
      total.textContent = usd(cuotaUsd);
      hint.textContent = "Billetes en dólares por el valor exacto de la cuota.";
    } else {
      const fx = Number(fxInput.value);
      total.textContent = fx > 0 ? ars(toArs(cuotaUsd, fx)) : "—";
      hint.textContent = fx > 0 ? `${usd(cuotaUsd)} × $ ${rateFmt(fx)}, redondeado hacia arriba` : "Ingresá la cotización";
    }
  };
  wrap.addEventListener("input", update);
  wrap.addEventListener("change", update);
  update();
  return wrap;
}

function readPayment(fd) {
  const p = { medio: fd.get("medio"), moneda: fd.get("moneda"), fecha: fd.get("fecha"), nota: fd.get("nota") };
  if (p.moneda === "ARS") p.cotizacion = Number(fd.get("cotizacion"));
  return p;
}

async function currentRate() {
  try {
    return (await api("/api/admin/resumen")).rate;
  } catch {
    return null;
  }
}

async function payDialog(b, next) {
  const rate = await currentRate();
  openDialog(
    `Registrar pago · cuota ${next.number} de ${b.planCount}`,
    [
      el("p", { class: "muted", style: "margin:0" }, `${b.firstName} ${b.lastName} · ${b.id}. Cuota de ${usd(next.usd)}, vence ${date(next.dueDate)}.`),
      paymentFields(next.usd, rate),
    ],
    "Registrar pago",
    async (fd) => render(await api(`/api/admin/reservas/${b.id}/pagos`, readPayment(fd))),
  );
}

function voidDialog(b, p) {
  openDialog(
    "Anular pago",
    [
      el("p", { style: "margin:0" }, `Cuota ${p.cuota}: ${amount(p)} (${p.channelLabel}). La cuota vuelve a quedar pendiente. El pago no se borra: queda anulado con el motivo.`),
      el("div", { class: "f" }, el("label", { for: "vm" }, "Motivo"), el("textarea", { id: "vm", name: "motivo", required: true, minlength: 5, maxlength: 300 })),
    ],
    "Anular pago",
    async (fd) => render(await api(`/api/admin/pagos/${p.id}/anular`, { motivo: fd.get("motivo") })),
    { danger: true },
  );
}

function cancelDialog(b) {
  openDialog(
    `Cancelar reserva ${b.id}`,
    [
      el("p", { style: "margin:0" }, `Libera el lugar y le avisa a ${b.firstName} por email con el motivo. Pagó ${usd(b.paidUsd)}: si corresponde reintegro, se hace por fuera según la Política de Cancelación.`),
      el("div", { class: "f" }, el("label", { for: "cm" }, "Motivo"), el("textarea", { id: "cm", name: "motivo", required: true, minlength: 5, maxlength: 300 })),
    ],
    "Cancelar reserva",
    async (fd) => render(await api(`/api/admin/reservas/${b.id}/cancelar`, { motivo: fd.get("motivo") })),
    { danger: true },
  );
}

/* ---------------- Venta en el local ---------------- */

async function nuevaView() {
  const cat = await loadCatalog();
  const rate = await currentRate();
  const err = el("div", { class: "alert", role: "alert", tabindex: "-1" });
  const selPkg = el("select", { id: "np", name: "paquete", required: true }, el("option", { value: "" }, "Elegí un paquete"), cat.map((p) => el("option", { value: p.id }, `${p.name} · ${usd(p.priceUsd)}`)));
  const selDep = el("select", { id: "nd", name: "salida", required: true, disabled: true });
  const selPlan = el("select", { id: "nc", name: "cuotas", required: true, disabled: true });
  const payBox = el("div");
  const fieldErr = (name) => el("span", { class: "err", id: `ne-${name}` });

  const pkg = () => cat.find((p) => p.id === selPkg.value);
  const dep = () => pkg()?.departures.find((d) => d.id === selDep.value);
  function refreshPay() {
    const p = pkg();
    const n = Number(selPlan.value);
    // Igual que el servidor: cuotas iguales y los centavos sobrantes en la cuota 1.
    const cents = p ? Math.round(p.priceUsd * 100) : 0;
    const first = n ? (Math.floor(cents / n) + (cents % n)) / 100 : 0;
    payBox.replaceChildren(p && n ? paymentFields(first, rate) : el("p", { class: "muted", style: "margin:0" }, "Elegí paquete, salida y plan para ver la cuota 1."));
  }
  selPkg.addEventListener("change", () => {
    const p = pkg();
    selDep.disabled = !p;
    selDep.replaceChildren(el("option", { value: "" }, "Elegí una salida"), ...(p?.departures ?? []).map((d) => el("option", { value: d.id, disabled: d.seatsLeft === 0 }, `${date(d.date)} · ${d.seatsLeft ? `${d.seatsLeft} lugares` : "agotada"}`)));
    selDep.dispatchEvent(new Event("change"));
  });
  selDep.addEventListener("change", () => {
    const d = dep();
    selPlan.disabled = !d;
    selPlan.replaceChildren(el("option", { value: "" }, "Elegí un plan"), ...(d?.plans ?? []).map((n) => el("option", { value: n }, n === 1 ? `Pago único · ${usd(pkg().priceUsd)}` : `${n} cuotas de ${usd(pkg().priceUsd / n)}`)));
    refreshPay();
  });
  selPlan.addEventListener("change", refreshPay);

  const form = el(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        err.textContent = "";
        form.querySelectorAll(".err").forEach((x) => (x.textContent = ""));
        const fd = new FormData(form);
        if (!fd.get("medio")) { err.textContent = "Elegí paquete, salida y plan."; return err.focus(); }
        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const b = await api("/api/admin/reservas", {
            nombre: fd.get("nombre"), apellido: fd.get("apellido"), email: fd.get("email"), telefono: fd.get("telefono"),
            salida: fd.get("salida"), cuotas: Number(fd.get("cuotas")), terms: fd.get("terms") === "on", pago: readPayment(fd),
          });
          catalog = null;
          location.hash = `reserva/${b.id}`;
        } catch (ex) {
          err.textContent = ex.message;
          for (const [k, m] of Object.entries(ex.data?.fields ?? {})) { const x = document.getElementById(`ne-${k}`); if (x) x.textContent = m; }
          err.focus();
          btn.disabled = false;
        }
      },
    },
    err,
    el("div", { class: "two" },
      el("div", { class: "f" }, el("label", { for: "nn" }, "Nombre"), el("input", { id: "nn", name: "nombre", required: true, maxlength: 60 }), fieldErr("nombre")),
      el("div", { class: "f" }, el("label", { for: "na" }, "Apellido"), el("input", { id: "na", name: "apellido", required: true, maxlength: 60 }), fieldErr("apellido"))),
    el("div", { class: "two" },
      el("div", { class: "f" }, el("label", { for: "ne" }, "Email ", el("small", {}, "será su usuario")), el("input", { id: "ne", name: "email", type: "email", required: true, maxlength: 120 }), fieldErr("email")),
      el("div", { class: "f" }, el("label", { for: "nt" }, "WhatsApp ", el("small", {}, "con código de país")), el("input", { id: "nt", name: "telefono", type: "tel", required: true, placeholder: "+54 9 11 1234 5678" }), fieldErr("telefono"))),
    el("div", { class: "toolbar" },
      el("div", { class: "f" }, el("label", { for: "np" }, "Paquete"), selPkg),
      el("div", { class: "f" }, el("label", { for: "nd" }, "Salida"), selDep, fieldErr("salida")),
      el("div", { class: "f" }, el("label", { for: "nc" }, "Plan en USD"), selPlan, fieldErr("cuotas"))),
    el("h2", { class: "d", style: "font-size:16px;margin:8px 0 0" }, "Pago de la cuota 1"),
    payBox,
    el("label", { class: "chk" }, el("input", { type: "checkbox", name: "terms", required: true }), el("span", {}, "El viajero aceptó los Términos y Condiciones, la Política de Privacidad y la Política de Cancelación.")),
    fieldErr("terms"),
    el("button", { class: "btn btn-primary btn-block", type: "submit" }, "Crear reserva y registrar cuota 1"),
    el("p", { class: "muted small", style: "margin:0" }, "Al guardar se crea la cuenta del viajero y le llega por email el comprobante con el enlace para crear su contraseña."),
  );
  refreshPay();
  show(el("h1", { class: "d" }, "Venta en el local"), panel(form));
}

/* ---------------- Alertas ---------------- */

async function alertasView() {
  const rows = await api("/api/admin/alertas");
  show(
    el("h1", { class: "d" }, "Alertas"),
    el("p", { class: "muted", style: "margin:0" }, "Pagos que necesitan una decisión del equipo y avisos del sistema. Quedan registrados aunque se resuelvan."),
    rows.length
      ? el("div", { class: "tblw" }, el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "Fecha"), el("th", {}, "Qué pasó"), el("th", {}, "Reserva"))),
          el("tbody", {}, rows.map((r) => el("tr", {},
            el("td", {}, dateTime(r.at)),
            el("td", {}, EVENTS[r.event] ?? r.event, r.data?.error ? el("span", { class: "muted small" }, el("br"), r.data.error) : ""),
            el("td", {}, r.data?.bookingId ? el("a", { href: `#reserva/${r.data.bookingId}` }, r.data.bookingId) : "—"))))))
      : el("p", { class: "empty" }, "No hay alertas."),
  );
}

start();

/* ---------------- Paquetes y salidas (CU-11) ---------------- */

const input = (id, label, attrs = {}, hint) =>
  el("div", { class: "f" }, el("label", { for: id }, label, hint ? el("small", {}, ` ${hint}`) : ""), el(attrs.rows ? "textarea" : "input", { id, ...attrs }));
const check = (name, label, checked) =>
  el("label", { class: "chk" }, el("input", { type: "checkbox", name, checked }), el("span", {}, label));

function packageDialog(pkg) {
  const v = pkg ?? { name: "", nights: "", description: "", includes: [], priceUsd: "", featured: false, published: false, sort: "" };
  const form = openDialog(
    pkg ? `Editar ${pkg.name}` : "Nuevo paquete",
    [
      input("pk-name", "Nombre", { name: "name", required: true, maxlength: 80, value: v.name }),
      el("div", { class: "two" },
        input("pk-price", "Precio por persona", { name: "priceUsd", type: "number", min: 1, step: "0.01", required: true, value: v.priceUsd }, "en USD"),
        input("pk-nights", "Duración", { name: "nights", maxlength: 60, value: v.nights, placeholder: "10 noches · 5 + 5" })),
      input("pk-desc", "Descripción", { name: "description", rows: 3, maxlength: 400 }),
      input("pk-inc", "Qué incluye", { name: "includes", rows: 5 }, "un ítem por línea"),
      el("div", { class: "two" },
        input("pk-sort", "Orden en la web", { name: "sort", type: "number", step: 1, value: v.sort }, "menor primero"),
        el("div", { style: "display:grid;gap:10px;align-content:end" },
          check("featured", "Destacado", v.featured),
          check("published", "Publicado en la web", v.published))),
      pkg && pkg.departures.some((d) => d.total > 0)
        ? el("p", { class: "muted small", style: "margin:0" }, "Cambiar el precio no modifica las reservas ya hechas: cada una conserva el precio con el que se reservó.")
        : "",
    ],
    pkg ? "Guardar cambios" : "Crear paquete",
    async (fd) => {
      const body = {
        name: fd.get("name"), priceUsd: Number(fd.get("priceUsd")), nights: fd.get("nights"), description: fd.get("description"),
        includes: String(fd.get("includes")).split("\n"), sort: fd.get("sort"), featured: fd.get("featured") === "on", published: fd.get("published") === "on",
      };
      await api(pkg ? `/api/admin/paquetes/${pkg.id}` : "/api/admin/paquetes", body, pkg ? "PUT" : "POST");
      catalog = null;
      paquetesView();
    },
  );
  form.querySelector("#pk-desc").value = v.description;
  form.querySelector("#pk-inc").value = v.includes.join("\n");
}

function departureDialog(pkg, dep) {
  const locked = dep && dep.total > 0;
  openDialog(
    dep ? `Editar salida del ${date(dep.date)}` : `Nueva salida · ${pkg.name}`,
    [
      el("div", { class: "two" },
        input("dp-date", "Salida", { name: "date", type: "date", required: true, value: dep?.date ?? "", readonly: locked }, locked ? "tiene reservas" : ""),
        input("dp-ret", "Vuelta", { name: "returnDate", type: "date", required: true, value: dep?.returnDate ?? "" })),
      input("dp-seats", "Cupo", { name: "seats", type: "number", min: Math.max(1, dep?.taken ?? 1), max: 500, step: 1, required: true, value: dep?.seats ?? "" }, dep?.taken ? `${dep.taken} ${dep.taken === 1 ? "ocupado" : "ocupados"}` : ""),
      check("published", "Publicada en la web", dep ? dep.published : true),
      dep?.total ? el("p", { class: "muted small", style: "margin:0" }, "Si la ocultás deja de verse en la web, pero sus reservas siguen igual.") : "",
    ],
    dep ? "Guardar cambios" : "Crear salida",
    async (fd) => {
      const body = { date: fd.get("date"), returnDate: fd.get("returnDate"), seats: Number(fd.get("seats")), published: fd.get("published") === "on" };
      await api(dep ? `/api/admin/salidas/${dep.id}` : `/api/admin/paquetes/${pkg.id}/salidas`, body, dep ? "PUT" : "POST");
      catalog = null;
      paquetesView();
    },
  );
}

function confirmDelete(title, text, path) {
  openDialog(title, [el("p", { style: "margin:0" }, text)], "Borrar", async () => {
    await api(path, {}, "DELETE");
    catalog = null;
    paquetesView();
  }, { danger: true });
}

async function paquetesView() {
  const pkgs = await api("/api/admin/paquetes");
  const card = (p) => {
    const hasBookings = p.departures.some((d) => d.total > 0);
    const deps = p.departures.length
      ? el("div", { class: "tblw" }, el("table", {},
          el("thead", {}, el("tr", {}, el("th", {}, "Salida"), el("th", {}, "Vuelta"), el("th", { class: "num" }, "Ocupados"), el("th", {}, "Cuotas hoy"), el("th", {}, "En la web"), el("th", {}, ""))),
          el("tbody", {}, p.departures.map((d) => el("tr", {},
            el("td", {}, date(d.date)),
            el("td", {}, date(d.returnDate)),
            el("td", { class: "num" }, `${d.taken} / ${d.seats}`),
            el("td", {}, d.maxPlan ? (d.maxPlan === 1 ? "Solo pago único" : `Hasta ${d.maxPlan}`) : el("span", { class: "status-bad" }, "Ya no se puede cobrar")),
            el("td", {}, d.past ? pill(["Pasada", ""]) : d.published && p.published ? pill(["Publicada", "status-ok"]) : pill(["Oculta", "status-warn"])),
            el("td", {}, el("div", { class: "btns", style: "justify-content:flex-end" },
              el("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => departureDialog(p, d) }, "Editar"),
              d.total === 0 && el("button", { class: "btn btn-danger btn-sm", type: "button", onclick: () => confirmDelete("Borrar salida", `Se borra la salida del ${date(d.date)}. No tiene reservas.`, `/api/admin/salidas/${d.id}`) }, "Borrar"))))))))
      : el("p", { class: "muted", style: "margin:0" }, "Sin salidas. Agregá una para que el paquete se vea en la web.");
    return panel(
      el("div", { class: "detail-head" },
        el("div", { style: "display:grid;gap:6px" },
          el("div", { class: "btns" }, p.published ? pill(["Publicado", "status-ok"]) : pill(["Oculto", "status-warn"]), p.featured && pill(["Destacado", ""])),
          el("h2", { class: "d", style: "font-size:clamp(20px,2.4vw,26px)" }, p.name),
          el("span", { class: "muted" }, [usd(p.priceUsd), p.nights].filter(Boolean).join(" · "))),
        el("div", { class: "btns" },
          el("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => departureDialog(p) }, "Agregar salida"),
          el("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => packageDialog(p) }, "Editar paquete"),
          !hasBookings && el("button", { class: "btn btn-danger btn-sm", type: "button", onclick: () => confirmDelete("Borrar paquete", `Se borra ${p.name} con sus salidas. No tiene reservas.`, `/api/admin/paquetes/${p.id}`) }, "Borrar"))),
      p.description && el("p", { style: "margin:0" }, p.description),
      p.includes.length ? el("ul", { class: "small muted", style: "margin:0;padding-left:18px" }, p.includes.map((x) => el("li", {}, x))) : "",
      deps,
    );
  };
  show(
    el("div", { class: "detail-head" },
      el("h1", { class: "d" }, "Paquetes y salidas"),
      el("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => packageDialog() }, "Nuevo paquete")),
    el("p", { class: "muted", style: "margin:0" }, "Los cambios se ven en la web al instante. Un paquete se muestra si está publicado y tiene al menos una salida publicada a la que todavía se llega a cobrar."),
    ...(pkgs.length ? pkgs.map(card) : [el("p", { class: "empty" }, "No hay paquetes.")]),
  );
}
