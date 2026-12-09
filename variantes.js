// /1 a /5: la landing real (public/index.html) con la intro del logo con video
// de los bocetos A a E. Se arman en el servidor a partir de index.html, así hay
// una sola landing que mantener: reservas, pagos, cuenta y panel son los mismos.
//
// index.html marca dos bloques: <!--@intro ...--> … <!--@/intro--> (la animación del
// contador, que se reemplaza por la intro) y <!--@hero ...--> … <!--@/hero--> (la
// portada, que se quita). Cada intro-variantes/N.html trae tres partes:
// <!--@head--> (estilos), <!--@body--> (la intro) y <!--@scripts--> (su animación).
import { readFile, stat } from "node:fs/promises";

export const VARIANTES = ["1", "2", "3", "4", "5"];

const INDEX = new URL("./public/index.html", import.meta.url);
const DIR = new URL("./intro-variantes/", import.meta.url);
const cache = new Map();

function part(frag, name, file) {
  const tag = `<!--@${name}-->`;
  const a = frag.indexOf(tag);
  if (a < 0) throw new Error(`${file}: falta ${tag}`);
  const rest = frag.slice(a + tag.length);
  const b = rest.search(/<!--@\w+-->/);
  return (b < 0 ? rest : rest.slice(0, b)).trim();
}

function swap(html, name, replacement) {
  const re = new RegExp(`<!--@${name}\\b[\\s\\S]*?<!--@/${name}-->`);
  if (!re.test(html)) throw new Error(`index.html: falta el bloque <!--@${name}--> … <!--@/${name}-->`);
  return html.replace(re, () => replacement);
}

function insertBefore(html, marker, text) {
  const i = html.indexOf(marker);
  if (i < 0) throw new Error(`index.html: falta ${marker}`);
  return html.slice(0, i) + text + html.slice(i);
}

export async function renderVariante(n) {
  const file = new URL(`${n}.html`, DIR);
  const [si, sv] = await Promise.all([stat(INDEX), stat(file)]);
  const key = `${si.mtimeMs}:${sv.mtimeMs}`;
  const hit = cache.get(n);
  if (hit && hit.key === key) return hit.html;

  const [page, frag] = await Promise.all([readFile(INDEX, "utf8"), readFile(file, "utf8")]);
  const name = `intro-variantes/${n}.html`;
  let html = swap(page, "intro", part(frag, "body", name));
  html = swap(html, "hero", "");
  html = insertBefore(html, "</head>",
    `<meta name="robots" content="noindex">\n<link rel="stylesheet" href="/intro/intro.css">\n${part(frag, "head", name)}\n`);
  html = insertBefore(html, '<script type="module" src="/app.js">',
    `<script src="/intro/logo-intro.js"></script>\n${part(frag, "scripts", name)}\n`);

  cache.set(n, { key, html });
  return html;
}
