// Enlace de pago de los recordatorios: muestra la cuota y lleva a Mercado Pago sin iniciar sesión.
import { usd, ars, rateFmt, date, el, api } from "/fmt.js";

const root = document.getElementById("root");
const token = new URLSearchParams(location.search).get("t");

const panel = (...children) => el("section", { class: "panel" }, ...children);
const show = (...nodes) => root.replaceChildren(...nodes);

function message(title, text) {
  show(
    panel(
      el("h1", { class: "d" }, title),
      el("p", { style: "margin:0" }, text),
      el("div", { class: "ctas" }, el("a", { class: "btn btn-primary", href: "/cuenta.html" }, "Ir a mi cuenta")),
    ),
  );
}

async function load() {
  if (!token) return message("Enlace incompleto", "Abrí el enlace completo que te enviamos por email, o entrá a tu cuenta para pagar.");
  let d;
  try {
    d = await api(`/api/pagar-enlace?t=${encodeURIComponent(token)}`);
  } catch (err) {
    if (err.data?.expired) return message("El enlace venció", "Entrá a tu cuenta para pagar la cuota. Si no tenés contraseña, desde ahí te mandamos un enlace para crearla.");
    return message("No pudimos cargar la cuota", err.message);
  }
  if (d.state === "completada") return message(`¡Ya está todo pago, ${d.firstName}!`, `Tu reserva ${d.bookingId} (${d.packageName}) no tiene cuotas pendientes.`);
  if (d.state !== "pendiente") return message("Esta reserva no tiene cuotas para pagar", "Si creés que es un error, escribinos por WhatsApp.");

  const overdue = d.dueDate < new Date().toISOString().slice(0, 10);
  const err = el("div", { class: "alert", role: "alert" });
  const label = `Pagar cuota ${d.cuota}`;
  const btn = el(
    "button",
    {
      class: "btn btn-primary btn-block",
      type: "button",
      onclick: async () => {
        btn.disabled = true;
        btn.textContent = "Abriendo Mercado Pago…";
        err.textContent = "";
        try {
          const r = await api("/api/pagar-enlace", { t: token });
          sessionStorage.setItem("payLink", location.href); // para reintentar desde resultado.html
          location.href = r.checkoutUrl;
        } catch (ex) {
          err.textContent = ex.message;
          btn.disabled = false;
          btn.textContent = label;
        }
      },
    },
    label,
  );

  show(
    panel(
      el("span", { class: `lbl ${overdue ? "status-bad" : "status-warn"}` }, overdue ? "Cuota vencida" : "Cuota a pagar"),
      el("h1", { class: "d" }, `Hola, ${d.firstName}`),
      el(
        "dl",
        { class: "kv tabular" },
        el("dt", {}, "Reserva"), el("dd", {}, d.bookingId),
        el("dt", {}, "Paquete"), el("dd", {}, `${d.packageName} · salida ${date(d.departureDate)}`),
        el("dt", {}, "Cuota"), el("dd", {}, `${d.cuota} de ${d.cuotas} · vence ${date(d.dueDate)}`),
        el("dt", {}, "Monto"),
        el(
          "dd",
          {},
          usd(d.usd),
          d.estimatedArs ? el("span", { class: "muted" }, ` ≈ ${ars(d.estimatedArs)} hoy (dólar ${d.rate.source} a $ ${rateFmt(d.rate.sell)})`) : "",
        ),
      ),
      el(
        "p",
        { class: "muted small", style: "margin:0" },
        `El monto en pesos se fija al tocar el botón, con el dólar del momento, y vale ${d.paymentWindowMinutes} minutos. Se paga en 1 pago con Mercado Pago.`,
      ),
      err,
      btn,
      el("p", { class: "muted small", style: "margin:0" }, "También podés pagarla en nuestro local, en efectivo en dólares o en pesos."),
    ),
  );
}

load();
