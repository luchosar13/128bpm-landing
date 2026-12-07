// Envío de emails. Con RESEND_API_KEY y MAIL_FROM configurados se envía por Resend;
// si no, el email se muestra en la consola (desarrollo).
const { RESEND_API_KEY, MAIL_FROM } = process.env;

export async function sendMail({ to, subject, text }) {
  if (!RESEND_API_KEY || !MAIL_FROM || !to.includes("@")) {
    console.log(`\n[mail] Para: ${to}\n[mail] Asunto: ${subject}\n${text}\n`);
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: MAIL_FROM, to, subject, text }),
    });
    if (!res.ok) console.error(`[mail] Resend respondió ${res.status}:`, await res.text());
  } catch (err) {
    console.error("[mail] No se pudo enviar:", err.message);
  }
}
