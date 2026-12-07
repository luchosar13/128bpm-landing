import { usd, ars, rateFmt, date, el, api } from "/fmt.js";

const root = document.getElementById("root");
const paymentId = new URLSearchParams(location.search).get("pago");
const POLL_MS = 3000;
const MAX_POLLS = 40; // ~2 minutos

function show(...nodes) {
  root.replaceChildren(...nodes);
}

function panel(...children) {
  return el("section", { class: "panel" }, ...children);
}

if (!paymentId) {
  show(panel(el("h1", { class: "d" }, "No encontramos el pago"), el("a", { class: "btn btn-primary", href: "/#reserva" }, "Volver a la reserva")));
} else {
  poll(0);
}

async function poll(n) {
  let data;
  try {
    data = await api(`/api/pagos/${encodeURIComponent(paymentId)}`);
  } catch (err) {
    if (err.status === 404 || err.status === 400) {
      return show(panel(el("h1", { class: "d" }, "No encontramos el pago"), el("a", { class: "btn btn-primary", href: "/#reserva" }, "Volver a la reserva")));
    }
    data = null;
  }
  if (data?.status === "aprobado") return approved(data);
  if (data && ["rechazado", "expirado", "error"].includes(data.status)) return failed(data);
  if (n >= MAX_POLLS) return waiting(data, true);
  if (n === 0 || n === 3) waiting(data, false);
  setTimeout(() => poll(n + 1), POLL_MS);
}

function amountLine(d) {
  const conv = `${usd(d.usd)} = ${ars(d.ars)} (dólar ${d.fxSource} a $ ${rateFmt(d.fx)})`;
  if (d.paymentMode === "tarjeta")
    return `Pago total: ${conv}${d.cardInstallments > 1 ? `, con tarjeta en ${d.cardInstallments} cuotas` : ""}`;
  return `Cuota ${d.cuota} de ${d.cuotas}: ${conv}`;
}

function waiting(d, final) {
  show(
    panel(
      el("div", { class: "spinner", "aria-hidden": "true", hidden: final }),
      el("span", { class: "lbl status-warn" }, "Pago en proceso"),
      el("h1", { class: "d" }, final ? "Todavía no tenemos la confirmación" : "Esperando la confirmación de Mercado Pago"),
      d && el("p", { class: "muted", style: "margin:0" }, amountLine(d)),
      el(
        "p",
        { style: "margin:0" },
        final
          ? "Algunos medios tardan en acreditarse. Apenas Mercado Pago lo confirme, tu lugar queda reservado y te llega un email con el acceso a tu cuenta."
          : "Puede tardar unos segundos. No cierres esta página.",
      ),
      final && el("button", { class: "btn btn-ghost", type: "button", onclick: () => { show(panel(el("div", { class: "spinner" }))); poll(0); } }, "Volver a consultar"),
    ),
  );
}

// Cuota 1: vuelve a la reserva. Las siguientes: al enlace del recordatorio si vino de ahí, o a la cuenta.
function retryHref(d) {
  if (d.cuota === 1) return "/#reserva";
  return sessionStorage.getItem("payLink") ?? "/cuenta.html";
}

function failed(d) {
  show(
    panel(
      el("span", { class: "lbl status-bad" }, d.status === "expirado" ? "Pago vencido" : "Pago no completado"),
      el("h1", { class: "d" }, "El pago no se completó"),
      el(
        "p",
        { style: "margin:0" },
        d.status === "expirado"
          ? "Pasó el tiempo para pagar con ese monto en pesos. Volvé a intentarlo: recalculamos la cuota con el dólar del momento."
          : "Mercado Pago no aprobó el pago y no se te cobró nada. Podés intentar con otro medio.",
      ),
      el("div", { class: "ctas" }, el("a", { class: "btn btn-primary", href: retryHref(d) }, "Intentar de nuevo")),
    ),
  );
}

function approved(d) {
  const b = d.booking;
  const ticket = panel(
    el("img", { src: "/assets/isotipo.png", alt: "", width: 56, height: 56, class: "pulse", style: "width:56px;height:auto" }),
    el("span", { class: "lbl status-ok" }, "Pago aprobado"),
    el("h1", { class: "d" }, b ? `¡Tu lugar está confirmado, ${b.firstName}!` : "¡Pago aprobado!"),
    b &&
      el(
        "dl",
        { class: "kv tabular" },
        el("dt", {}, "Reserva"), el("dd", {}, b.id),
        el("dt", {}, "Paquete"), el("dd", {}, b.packageName),
        el("dt", {}, "Salida"), el("dd", {}, `${date(b.departureDate)} → ${date(b.returnDate)}`),
        el("dt", {}, "Pagaste"), el("dd", {}, amountLine(d)),
      ),
    el("p", { class: "muted", style: "margin:0" }, b ? `Te enviamos el comprobante a ${b.email}. El equipo te va a escribir por WhatsApp.` : "Te enviamos el comprobante por email."),
  );
  show(ticket, accountPanel(d));
}

function accountPanel(d) {
  const a = d.account;
  if (a.loggedIn) {
    return panel(el("h2", { class: "d" }, "Tu cuenta"), el("a", { class: "btn btn-primary", href: "/cuenta.html" }, "Ver mi paquete y mis cuotas"));
  }
  if (a.canActivateHere) {
    const err = el("div", { class: "alert", role: "alert" });
    const pass = el("input", { id: "p1", type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const pass2 = el("input", { id: "p2", type: "password", autocomplete: "new-password", minlength: 8, required: true });
    const btn = el("button", { class: "btn btn-primary btn-block", type: "submit" }, "Crear mi cuenta");
    const form = el(
      "form",
      {
        onsubmit: async (e) => {
          e.preventDefault();
          if (pass.value.length < 8) return (err.textContent = "La contraseña tiene que tener al menos 8 caracteres.");
          if (pass.value !== pass2.value) return (err.textContent = "Las contraseñas no coinciden.");
          btn.disabled = true;
          try {
            await api("/api/cuenta/activar", { paymentId, password: pass.value });
            location.href = "/cuenta.html";
          } catch (ex) {
            err.textContent = ex.message;
            btn.disabled = false;
          }
        },
      },
      err,
      el("div", { class: "f" }, el("label", { for: "p1" }, "Contraseña ", el("small", {}, "mínimo 8 caracteres")), pass),
      el("div", { class: "f" }, el("label", { for: "p2" }, "Repetí la contraseña"), pass2),
      btn,
    );
    return panel(
      el("span", { class: "lbl" }, "Último paso"),
      el("h2", { class: "d" }, "Creá tu contraseña"),
      el("p", { class: "muted", style: "margin:0" }, `Tu usuario es ${d.booking?.email ?? "tu email"}. Con tu cuenta ves tu paquete, tus cuotas y pagás las próximas.`),
      form,
    );
  }
  if (a.needsPassword) {
    return panel(
      el("h2", { class: "d" }, "Revisá tu email"),
      el("p", { style: "margin:0" }, "Te enviamos un enlace para crear tu contraseña y entrar a tu cuenta. Vale 7 días."),
      el("a", { class: "btn btn-ghost", href: "/cuenta.html#enlace" }, "No me llegó el email"),
    );
  }
  return panel(el("h2", { class: "d" }, "Tu cuenta"), el("a", { class: "btn btn-primary", href: "/cuenta.html" }, "Iniciar sesión"));
}
