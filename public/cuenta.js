import { usd, ars, rateFmt, date, dateTime, el, api } from "/fmt.js";

const root = document.getElementById("root");
const PHOTOS = { full: "/assets/ibiza-openair.jpg", ibiza: "/assets/ibiza-esvedra.jpg", london: "/assets/london-night.jpg" };
const STATUS = {
  pagada: ["Pagada", "status-ok"],
  en_proceso: ["En proceso", "status-warn"],
  impaga: ["Pendiente", ""],
};

const show = (...n) => root.replaceChildren(...n);
const panel = (...c) => el("section", { class: "panel" }, ...c);
const field = (id, label, attrs) =>
  el("div", { class: "f" }, el("label", { for: id }, label), el("input", { id, name: id, required: true, ...attrs }));

function formWith({ fields, submitLabel, onSubmit }) {
  const err = el("div", { class: "alert", role: "alert" });
  const btn = el("button", { class: "btn btn-primary btn-block", type: "submit" }, submitLabel);
  const form = el(
    "form",
    {
      onsubmit: async (e) => {
        e.preventDefault();
        err.className = "alert";
        err.textContent = "";
        btn.disabled = true;
        try {
          await onSubmit(Object.fromEntries(new FormData(form)), err);
        } catch (ex) {
          err.textContent = ex.message;
        }
        btn.disabled = false;
      },
    },
    err,
    ...fields,
    btn,
  );
  return form;
}

/* ---------- Vistas sin sesión ---------- */

function setPasswordView(token) {
  show(
    panel(
      el("span", { class: "lbl" }, "Tu cuenta 128BPM"),
      el("h1", { class: "d" }, "Creá tu contraseña"),
      el("p", { class: "muted", style: "margin:0" }, "Con ella entrás a ver tu paquete y pagar tus cuotas. Tu usuario es tu email."),
      formWith({
        fields: [
          field("password", "Contraseña", { type: "password", autocomplete: "new-password", minlength: 8 }),
          field("password2", "Repetí la contraseña", { type: "password", autocomplete: "new-password", minlength: 8 }),
        ],
        submitLabel: "Guardar y entrar",
        onSubmit: async (v, err) => {
          if (v.password.length < 8) throw new Error("La contraseña tiene que tener al menos 8 caracteres.");
          if (v.password !== v.password2) throw new Error("Las contraseñas no coinciden.");
          try {
            await api("/api/cuenta/activar", { token, password: v.password });
          } catch (ex) {
            if (ex.data?.expired) {
              err.replaceChildren(ex.message, " ", el("a", { href: "/cuenta.html#enlace" }, "Pedir un enlace nuevo"));
              return;
            }
            throw ex;
          }
          history.replaceState(null, "", "/cuenta.html");
          load();
        },
      }),
    ),
  );
}

function requestLinkView() {
  show(
    panel(
      el("h1", { class: "d" }, "Recibí un enlace de acceso"),
      el("p", { class: "muted", style: "margin:0" }, "Sirve para crear tu contraseña por primera vez o para recuperarla. Usá el email con el que reservaste."),
      formWith({
        fields: [field("email", "Email", { type: "email", autocomplete: "email" })],
        submitLabel: "Enviarme el enlace",
        onSubmit: async (v, err) => {
          await api("/api/cuenta/enlace", { email: v.email });
          err.className = "alert info";
          err.textContent = "Si ese email tiene una reserva, te llega un enlace en unos minutos. Revisá también la carpeta de spam.";
        },
      }),
      el("a", { href: "/cuenta.html", onclick: () => setTimeout(load) }, "Volver a iniciar sesión"),
    ),
  );
}

function loginView() {
  show(
    panel(
      el("span", { class: "lbl" }, "Mi cuenta"),
      el("h1", { class: "d" }, "Iniciá sesión"),
      formWith({
        fields: [
          field("email", "Email", { type: "email", autocomplete: "email" }),
          field("password", "Contraseña", { type: "password", autocomplete: "current-password" }),
        ],
        submitLabel: "Entrar",
        onSubmit: async (v) => {
          await api("/api/login", v);
          load();
        },
      }),
      el("p", { class: "small", style: "margin:0" }, el("a", { href: "/cuenta.html#enlace" }, "Olvidé mi contraseña o todavía no la creé")),
      el("p", { class: "muted small", style: "margin:0" }, "La cuenta se crea sola cuando pagás la primera cuota de tu reserva."),
    ),
  );
}

/* ---------- Panel del viajero ---------- */

function bookingView(b, rate) {
  const next = b.installments.find((i) => i.status !== "pagada");
  const pct = Math.round((b.paidUsd / b.priceUsd) * 100);
  const err = el("div", { class: "alert", role: "alert" });

  const payBtn =
    next &&
    el(
      "button",
      {
        class: "btn btn-primary",
        type: "button",
        onclick: async (e) => {
          e.currentTarget.disabled = true;
          e.currentTarget.textContent = "Abriendo Mercado Pago…";
          try {
            const r = await api("/api/cuotas/pagar", { bookingId: b.id });
            location.href = r.checkoutUrl;
          } catch (ex) {
            err.textContent = ex.message;
            e.currentTarget.disabled = false;
            e.currentTarget.textContent = `Pagar cuota ${next.number}`;
          }
        },
      },
      `Pagar cuota ${next.number}`,
    );

  const rows = b.installments.map((i) => {
    const [label, cls] = STATUS[i.status] ?? [i.status, ""];
    const overdue = i.status === "impaga" && i.dueDate < new Date().toISOString().slice(0, 10);
    return el(
      "tr",
      { class: next && i.number === next.number ? "next" : "" },
      el("td", {}, String(i.number)),
      el("td", {}, date(i.dueDate), overdue ? el("span", { class: "status-bad small" }, " · vencida") : ""),
      el("td", { class: "num" }, usd(i.usd)),
      el("td", {}, el("span", { class: `pill ${cls}` }, label)),
      el(
        "td",
        { class: "num" },
        i.paid
          ? el("span", {}, i.paid.currency === "USD" ? usd(i.paid.amount) : ars(i.paid.amount),
              el("br"),
              el("span", { class: "muted small" }, i.paid.fx ? `a $ ${rateFmt(i.paid.fx)} · ${date(i.paidAt)}` : date(i.paidAt)))
          : i.estimatedArs
            ? el("span", { class: "muted" }, `≈ ${ars(i.estimatedArs)} hoy`)
            : "—",
      ),
    );
  });

  return panel(
    el(
      "div",
      { class: "trip" },
      el("div", { class: "ph", style: `--img:url(${PHOTOS[b.packageId] ?? PHOTOS.full})`, "aria-hidden": "true" }),
      el(
        "div",
        { style: "display:grid;gap:12px" },
        el("span", { class: "lbl" }, `Reserva ${b.id} · ${b.status === "completada" ? "Completada" : "Confirmada"}`),
        el("h2", { class: "d", style: "font-size:clamp(22px,3vw,30px)" }, b.packageName),
        el(
          "dl",
          { class: "kv tabular" },
          el("dt", {}, "Salida"), el("dd", {}, `${date(b.departureDate)} → ${date(b.returnDate)}`),
          el("dt", {}, "Duración"), el("dd", {}, b.nights ?? "—"),
          el("dt", {}, "Plan"), el("dd", {}, b.planLabel),
          el("dt", {}, "Pago completo antes del"), el("dd", {}, date(b.payBy)),
        ),
        el("ul", { class: "small muted", style: "margin:0;padding-left:18px" }, b.includes.map((x) => el("li", {}, x))),
      ),
    ),
    el(
      "div",
      { style: "display:grid;gap:8px" },
      el("div", { style: "display:flex;justify-content:space-between;gap:12px", class: "tabular" },
        el("span", {}, `Pagaste ${usd(b.paidUsd)} de ${usd(b.priceUsd)}`),
        el("span", { class: "muted" }, `${pct}%`)),
      el("div", { class: "progress", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "Avance del pago" }, el("i", { style: `width:${pct}%` })),
    ),
    next
      ? el(
          "div",
          { class: "today", style: "grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px" },
          el(
            "div",
            { style: "display:grid;gap:2px" },
            el("span", { class: "small muted" }, `Próxima: cuota ${next.number}, vence ${date(next.dueDate)}`),
            el("b", { class: "tabular" }, next.estimatedArs ? `≈ ${ars(next.estimatedArs)}` : usd(next.usd)),
            el("span", { class: "small muted tabular" }, rate ? `${usd(next.usd)} × $ ${rateFmt(rate.sell)} BNA vendedor (${dateTime(rate.updatedAt)}). El monto exacto se fija al pagar.` : `${usd(next.usd)} en pesos al dólar BNA del momento.`),
          ),
          payBtn,
        )
      : el("p", { class: "status-ok", style: "margin:0" }, "Tu viaje está pago. ¡Nos vemos en la pista!"),
    err,
    el(
      "div",
      { class: "tblw" },
      el(
        "table",
        {},
        el("caption", { class: "hp" }, "Cuotas de la reserva"),
        el("thead", {}, el("tr", {}, el("th", {}, "Cuota"), el("th", {}, "Vence"), el("th", { class: "num" }, "Monto USD"), el("th", {}, "Estado"), el("th", { class: "num" }, "Pagado"))),
        el("tbody", {}, rows),
      ),
    ),
    el("p", { class: "muted small", style: "margin:0" }, "También podés pagar cualquier cuota en nuestro local, en efectivo en dólares o en pesos."),
  );
}

async function dashboard(me) {
  document.getElementById("nav-actions").replaceChildren(
    el("a", { class: "btn btn-ghost", href: "/#paquetes" }, "Paquetes"),
    el("button", { class: "btn btn-ghost", type: "button", onclick: async () => { await api("/api/logout", {}); load(); } }, "Salir"),
  );
  const head = el(
    "div",
    { style: "display:grid;gap:6px" },
    el("span", { class: "lbl" }, "Mi cuenta"),
    el("h1", { class: "d", style: "margin:0;font-size:clamp(28px,4vw,44px)" }, `Hola, ${me.user.firstName}`),
    el("span", { class: "muted" }, me.user.email),
  );
  if (!me.bookings.length) {
    return show(head, panel(el("h2", { class: "d" }, "Todavía no tenés reservas confirmadas"), el("a", { class: "btn btn-primary", href: "/#reserva" }, "Reservar un viaje")));
  }
  show(head, ...me.bookings.map((b) => bookingView(b, me.rate)));
}

async function load() {
  const token = new URLSearchParams(location.search).get("token");
  if (token) return setPasswordView(token);
  if (location.hash === "#enlace") return requestLinkView();
  try {
    dashboard(await api("/api/me"));
  } catch (err) {
    if (err.status === 401) loginView();
    else show(panel(el("h1", { class: "d" }, "No pudimos cargar tu cuenta"), el("p", {}, err.message)));
  }
}

window.addEventListener("hashchange", load);
load();
