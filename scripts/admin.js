// Alta, baja y cambio de contraseña de integrantes del equipo (P-73: cada persona con su usuario).
//   npm run admin -- crear email@dominio "Nombre Apellido"
//   npm run admin -- clave email@dominio
//   npm run admin -- desactivar email@dominio
//   npm run admin -- listar
// La contraseña se genera al azar y se muestra una sola vez.
import crypto from "node:crypto";
import { db, audit, nowIso } from "../db.js";
import { hashPassword } from "../auth.js";

const [cmd, emailArg, ...nameParts] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase();
const newPassword = () => crypto.randomBytes(12).toString("base64url");

async function main() {
  switch (cmd) {
    case "crear": {
      const name = nameParts.join(" ").trim();
      if (!email || !name) throw new Error('Uso: npm run admin -- crear email@dominio "Nombre Apellido"');
      if (await db.prepare("SELECT 1 FROM admins WHERE email = ?").get(email)) throw new Error("Ese email ya es del equipo.");
      const password = newPassword();
      await db.prepare("INSERT INTO admins (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)").run(
        email, name, await hashPassword(password), nowIso(),
      );
      await audit("consola", "equipo_alta", { email });
      console.log(`Listo. ${name} entra en /panel.html con:\n  ${email}\n  ${password}`);
      break;
    }
    case "clave": {
      const admin = await db.prepare("SELECT * FROM admins WHERE email = ?").get(email);
      if (!admin) throw new Error("No existe ese integrante.");
      const password = newPassword();
      await db.prepare("UPDATE admins SET password_hash = ?, active = 1 WHERE id = ?").run(await hashPassword(password), admin.id);
      await audit("consola", "equipo_clave", { email });
      console.log(`Nueva contraseña de ${email}: ${password}`);
      break;
    }
    case "desactivar": {
      const r = await db.prepare("UPDATE admins SET active = 0 WHERE email = ?").run(email);
      if (!r.changes) throw new Error("No existe ese integrante.");
      await audit("consola", "equipo_baja", { email });
      console.log(`${email} ya no puede entrar al panel.`);
      break;
    }
    case "listar":
      console.table(await db.prepare("SELECT email, name, active, created_at FROM admins ORDER BY id").all());
      break;
    default:
      console.log("Comandos: crear, clave, desactivar, listar");
  }
}

main()
  .then(() => db.close())
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
