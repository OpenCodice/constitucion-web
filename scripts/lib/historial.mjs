// Historial de git de los repos de datos, para la bitácora. Cada commit trae
// trailers deterministas (Documento, Tipo, Publicacion, artículos…) que
// escribe el extractor (scripts/trailers.py en constitucion-extractor y
// fiscal-extractor): se leen tal cual, nunca se interpreta el título.
//
// La API de GitHub no alcanza para esto (un diff por commit serían cientos de
// peticiones), así que se clona cada repo sin árbol de trabajo en .datos/ y se
// lee con git. Con REPOS_DATOS=<carpeta> se usan clones que ya existan ahí
// (en local, los del espacio de trabajo) en lugar de clonar.

import { spawn } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { ORG, REPOS, intentar } from "./comun.mjs";

const DATOS = fileURLToPath(new URL("../../.datos/", import.meta.url));

// `metadatos`: el commit solo cambió la metadata del documento (índices,
// segmentos, notas de reforma), no el texto de ningún artículo. `erratas`:
// una fe de erratas o aclaración publicada en el periódico oficial, que
// corrige el texto de un decreto anterior.
export const TIPOS_DOCUMENTO = ["reforma", "erratas", "correccion", "alta", "retiro", "metadatos"];
// Los tipos que cambian el texto de artículos que el commit enumera: de ellos
// se lee el texto de antes y después.
const CON_DIFERENCIA = ["reforma", "erratas", "correccion"];
const LISTAS = ["Articulos-Adicionados", "Articulos-Modificados", "Articulos-Derogados", "Articulos-Corregidos"];

// ------------------------------------------------------------------ git

function git(dir, args, entrada) {
  return new Promise((resolver, rechazar) => {
    const p = spawn("git", ["-C", dir, "-c", "core.quotePath=false", ...args], { stdio: ["pipe", "pipe", "pipe"] });
    const salida = [];
    const errores = [];
    p.stdout.on("data", (b) => salida.push(b));
    p.stderr.on("data", (b) => errores.push(b));
    p.on("error", rechazar);
    // Si git termina antes de leer la entrada, escribirle da EPIPE: el error
    // que importa es el de git, que llega con su código de salida.
    p.stdin.on("error", () => {});
    p.on("close", (codigo) => {
      if (codigo === 0) resolver(Buffer.concat(salida));
      else rechazar(new Error(`git ${args[0]}: ${Buffer.concat(errores).toString().trim() || `código ${codigo}`}`));
    });
    p.stdin.end(entrada ?? "");
  });
}

const existe = (ruta) =>
  access(ruta).then(
    () => true,
    () => false,
  );

// Carpeta de git del repo, al día con main. Los clones son --bare: solo hace
// falta el historial, no los decenas de miles de archivos de texto. Se abre
// una vez por corrida: la bitácora y el corpus leen el mismo clon.
const clones = new Map();
export function clon(repo) {
  if (!clones.has(repo)) clones.set(repo, abrir(repo));
  return clones.get(repo);
}

async function abrir(repo) {
  if (process.env.REPOS_DATOS) {
    const dir = join(process.env.REPOS_DATOS, repo);
    if (!(await existe(dir))) throw new Error(`no existe ${dir}`);
    return { dir, rev: "HEAD" };
  }
  const dir = join(DATOS, `${repo}.git`);
  if (await existe(dir)) {
    await git(dir, ["fetch", "--quiet", "--prune", "origin", "+refs/heads/main:refs/heads/main"]);
  } else {
    await mkdir(DATOS, { recursive: true });
    await git(DATOS, ["clone", "--quiet", "--bare", "--single-branch", "--branch", "main", `https://github.com/${ORG}/${repo}`, dir]);
  }
  return { dir, rev: "main" };
}

// Lee muchos blobs con un solo `git cat-file --batch`. Devuelve un Map
// revisión → texto (o null si no existe, como el padre del primer commit o un
// artículo que aún no estaba).
export async function leerBlobs(dir, revisiones) {
  const unicas = [...new Set(revisiones)];
  const resultado = new Map();
  if (!unicas.length) return resultado;
  const salida = await git(dir, ["cat-file", "--batch"], unicas.join("\n") + "\n");
  let i = 0;
  for (const rev of unicas) {
    const fin = salida.indexOf(10, i);
    const cabecera = salida.toString("utf8", i, fin);
    i = fin + 1;
    const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(cabecera);
    if (!m) {
      resultado.set(rev, null);
      continue;
    }
    const tam = Number(m[2]);
    resultado.set(rev, m[1] === "blob" ? salida.toString("utf8", i, i + tam) : null);
    i += tam + 1;
  }
  return resultado;
}

// Rutas de todos los archivos del repo en la revisión.
export async function arbol(dir, rev) {
  const salida = await git(dir, ["ls-tree", "-r", "--name-only", rev]);
  return salida.toString("utf8").split("\n").filter(Boolean);
}

// ------------------------------------------------------------------ disposición
// Espejo de esquema_de / _dir_articulos / _dir_metadata de trailers.py.

export function esquema(documento) {
  if (documento === "cpeum") return "cpeum";
  if (documento.includes("/")) return "estatal";
  return "corpus";
}

export function dirArticulos(documento) {
  const e = esquema(documento);
  return e === "cpeum" ? "articulos/" : e === "estatal" ? `${documento}/articulos/` : `${documento}/`;
}

export function dirMetadata(documento) {
  const e = esquema(documento);
  return e === "cpeum" ? "metadata/" : e === "estatal" ? `${documento}/metadata/` : `metadata/${documento}/`;
}

const rutaArticulo = (documento, clave) => `${dirArticulos(documento)}${clave}.md`;

// Los transitorios de cada decreto están junto a los artículos, en
// `transitorios/NNN.md`; null en los corpus que no tienen esa carpeta.
export function dirTransitorios(documento) {
  const base = dirArticulos(documento);
  return base.endsWith("articulos/") ? `${base.slice(0, -"articulos/".length)}transitorios/` : null;
}

export function esArticulo(ruta, documento) {
  const base = dirArticulos(documento);
  if (!ruta.startsWith(base)) return false;
  const resto = ruta.slice(base.length);
  return !resto.includes("/") && resto.endsWith(".md");
}

// ------------------------------------------------------------------ log

const lista = (v) =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function parsearLog(texto, repo) {
  const commits = [];
  for (const registro of texto.split("\x1e")) {
    if (!registro.trim()) continue;
    const [sha, padre, fecha, titulo, cuerpo, resto] = registro.split("\x1f");
    const trailers = {};
    const archivos = [];
    for (const linea of resto.split("\n")) {
      const archivo = /^([ACDMTUX])\t(.+)$/.exec(linea);
      if (archivo) {
        archivos.push({ estado: archivo[1], ruta: archivo[2] });
        continue;
      }
      const t = /^([A-Z][A-Za-z0-9-]*): (.+)$/.exec(linea);
      if (t) (trailers[t[1]] ??= []).push(t[2].trim());
    }
    const uno = (k) => trailers[k]?.[0] ?? null;
    const todos = (k) => (trailers[k] ?? []).flatMap(lista);
    const cuenta = (k) => (/^\d+$/.test(uno(k) ?? "") ? Number(uno(k)) : null);
    // El primer párrafo del cuerpo, si no es ya el bloque de trailers, es el
    // título del decreto tal como se publicó.
    const parrafo = (cuerpo ?? "").trim().split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
    commits.push({
      repo,
      // Posición en el log (0 es el más reciente): las fechas de commit
      // pueden repetirse, el orden del historial no.
      orden: commits.length,
      sha,
      padre: padre.split(" ")[0] || null,
      fecha,
      titulo,
      documento: uno("Documento"),
      tipo: uno("Tipo"),
      publicaciones: [...(trailers.Publicacion ?? [])].sort(),
      origen: uno("Publicacion-Origen"),
      medio: uno("Medio"),
      adicionados: lista(uno("Articulos-Adicionados")),
      modificados: lista(uno("Articulos-Modificados")),
      derogados: lista(uno("Articulos-Derogados")),
      corregidos: lista(uno("Articulos-Corregidos")),
      retirados: lista(uno("Articulos-Retirados")),
      fuente: uno("Fuente"),
      sha256: uno("Fuente-Sha256"),
      extractor: uno("Extractor"),
      separacion: uno("Separacion"),
      // Lo que traen los commits de una línea del tiempo (ver `esLinea`).
      verificacion: uno("Verificacion"),
      tituloDecreto: parrafo && !/^[A-Z][A-Za-z0-9-]*: /.test(parrafo) ? parrafo : null,
      decretos: todos("Decreto"),
      decretoFuentes: trailers["Decreto-Fuente"] ?? [],
      decretoSha256: trailers["Decreto-Sha256"] ?? [],
      transitorios: todos("Transitorios"),
      transitoriosSinLeer: todos("Transitorios-Sin-Leer"),
      parrafosSinCotejar: cuenta("Parrafos-Sin-Cotejar"),
      parrafosCotejoOptico: cuenta("Parrafos-Cotejo-Optico"),
      parrafosDistintos: cuenta("Parrafos-Distintos-Del-Decreto"),
      transcripcion: uno("Transcripcion"),
      archivos,
    });
  }
  return commits;
}

// Un commit de una línea del tiempo: el historial completo de un documento
// desde su publicación original, un commit por publicación del periódico
// oficial. Su fecha de git es el día de esa publicación (o el 2 de enero de
// 1970 si es anterior, porque git no admite fechas más antiguas), no cuándo
// se registró: su fecha es `Publicacion`. Se reconoce por `Verificacion`, que
// dice si su texto se extrajo del PDF consolidado o se reconstruyó.
export const esLinea = (c) => Boolean(c.verificacion);

export const articulosDe = (c) => [...new Set([...c.adicionados, ...c.modificados, ...c.derogados, ...c.corregidos, ...(c.retirados ?? [])])];

// ------------------------------------------------------------------ nombres

const leerJson = (texto) => {
  try {
    return texto ? JSON.parse(texto) : null;
  } catch {
    return null;
  }
};

// Nombre y sigla de cada documento según los registros vigentes del repo; los
// documentos retirados ya no están en ellos y se leen de su último índice.
async function nombres(dir, rev, repo, commits) {
  const res = {};
  if (repo === REPOS.federales || repo === REPOS.fiscal || repo === REPOS.estatales) {
    const registro = repo === REPOS.fiscal ? "metadata/documentos.json" : "fuentes.json";
    const blobs = await leerBlobs(dir, [`${rev}:${registro}`]);
    for (const d of leerJson(blobs.get(`${rev}:${registro}`))?.documentos ?? []) {
      res[d.clave] = { nombre: d.etiqueta, sigla: d.sigla, tipoDocumento: d.tipo };
    }
    const faltan = new Map();
    for (const c of commits) {
      // Las constituciones estatales se nombran por su estado (bitacora.mjs).
      if (c.documento && !res[c.documento] && !faltan.has(c.documento) && !c.documento.endsWith("/constitucion")) {
        // El último commit del documento: si es su retiro, el índice está en el padre.
        const r = c.tipo === "retiro" ? `${c.sha}^` : c.sha;
        faltan.set(c.documento, `${r}:${dirMetadata(c.documento)}articulos.json`);
      }
    }
    const indices = await leerBlobs(dir, [...faltan.values()]);
    for (const [doc, r] of faltan) {
      const idx = leerJson(indices.get(r));
      if (idx) res[doc] = { nombre: idx.etiqueta ?? null, sigla: idx.sigla ?? null, tipoDocumento: idx.tipo ?? null };
    }
  }
  return res;
}

// ------------------------------------------------------------------ texto

// Texto antes y después de cada artículo que el commit enumera, y de los
// transitorios que agrega o cambia. Las altas y los retiros no se comparan:
// serían la ley entera.
async function textos(dir, commits) {
  const pedidos = [];
  for (const c of commits) {
    if (!c.documento) continue;
    const base = dirTransitorios(c.documento);
    if (base) for (const clave of c.transitorios) pedidos.push(`${c.sha}^:${base}${clave}.md`, `${c.sha}:${base}${clave}.md`);
    if (!CON_DIFERENCIA.includes(c.tipo)) continue;
    for (const clave of articulosDe(c)) {
      const ruta = rutaArticulo(c.documento, clave);
      pedidos.push(`${c.sha}^:${ruta}`, `${c.sha}:${ruta}`);
    }
  }
  const blobs = await leerBlobs(dir, pedidos);
  for (const c of commits) {
    c.textos = {};
    c.textosTransitorios = {};
    const base = c.documento ? dirTransitorios(c.documento) : null;
    if (base) {
      for (const clave of c.transitorios) {
        const ruta = `${base}${clave}.md`;
        c.textosTransitorios[clave] = { ruta, antes: blobs.get(`${c.sha}^:${ruta}`) ?? null, despues: blobs.get(`${c.sha}:${ruta}`) ?? null };
      }
    }
    if (!CON_DIFERENCIA.includes(c.tipo)) continue;
    for (const clave of articulosDe(c)) {
      const ruta = rutaArticulo(c.documento, clave);
      c.textos[clave] = { ruta, antes: blobs.get(`${c.sha}^:${ruta}`) ?? null, despues: blobs.get(`${c.sha}:${ruta}`) ?? null };
    }
  }
}

// Fechas de reforma que anota el texto vigente de cada documento
// (metadata/reformas.json: fecha → artículos), con las claves de cada fecha, y
// su índice de artículos (articulos.json), para contar las reformas de cada
// artículo. Las fechas anteriores a su alta no están como commits.
async function reformasVigentes(dir, rev, commits) {
  const docs = [...new Set(commits.map((c) => c.documento).filter(Boolean))];
  const rutas = Object.fromEntries(docs.map((d) => [d, `${rev}:${dirMetadata(d)}reformas.json`]));
  const indices = Object.fromEntries(docs.map((d) => [d, `${rev}:${dirMetadata(d)}articulos.json`]));
  const blobs = await leerBlobs(dir, Object.values(rutas));
  const reformas = {};
  const articulos = {};
  for (const d of docs) {
    const r = leerJson(blobs.get(rutas[d]));
    if (r && typeof r === "object") {
      reformas[d] = Object.entries(r)
        .filter(([f]) => /^\d{4}-\d{2}-\d{2}$/.test(f))
        .map(([fecha, arts]) => {
          const claves = Array.isArray(arts) ? arts.filter((a) => typeof a === "string") : [];
          return { fecha, articulos: claves.length, claves };
        })
        .sort((a, b) => a.fecha.localeCompare(b.fecha));
    }
  }
  // El índice solo hace falta donde hay reformas.json.
  const conReformas = Object.keys(reformas);
  const idx = await leerBlobs(dir, conReformas.map((d) => indices[d]));
  for (const d of conReformas) {
    const xs = leerJson(idx.get(indices[d]))?.articulos;
    if (Array.isArray(xs)) {
      articulos[d] = xs
        .filter((a) => typeof a?.clave === "string")
        .map((a) => ({ clave: a.clave, etiqueta: a.etiqueta ?? null, numero: Number.isInteger(a.articulo) ? a.articulo : null }));
    }
  }
  return { reformas, articulos };
}

async function leerRepo(repo) {
  const { dir, rev } = await clon(repo);
  const log = await git(dir, [
    "log",
    "--no-merges",
    "--no-renames",
    "--name-status",
    "--format=%x1e%H%x1f%P%x1f%cI%x1f%s%x1f%b%x1f%(trailers:only,unfold)",
    rev,
  ]);
  const commits = parsearLog(log.toString("utf8"), repo);
  await textos(dir, commits);
  for (const c of commits) {
    // Las altas y retiros cuentan sus artículos por los archivos del commit.
    c.articulosArchivo = c.documento ? c.archivos.filter((a) => esArticulo(a.ruta, c.documento)) : [];
    c.archivosMetadata = c.documento ? c.archivos.filter((a) => a.ruta.startsWith(dirMetadata(c.documento))) : [];
  }
  const cabeza = (await git(dir, ["rev-parse", rev])).toString().trim();
  const { reformas, articulos } = await reformasVigentes(dir, rev, commits);
  return {
    repo,
    cabeza,
    commits,
    nombres: await nombres(dir, rev, repo, commits),
    reformas,
    articulos,
  };
}

// ------------------------------------------------------------------ versiones anteriores
// La historia de cada ley federal son sus tags `{documento}/{fecha}` en
// `leyes-federales`: una cadena de commits por ley, un tag por versión. Las
// versiones que salen de una copia archivada del PDF (`Verificacion:
// archivado`) son las anteriores a su alta. Un tag se puede regenerar, así
// que el sha de una versión no es referencia estable: su llave es
// (Documento, Publicacion), que es también el nombre de su tag.

// Llave de las versiones en lo que devuelve `leerHistorial`.
export const REPO_HISTORICO = "historico";
export const REPO_VERSIONES = "leyes-federales";
const TAG_VERSION = /^refs\/tags\/.+\/\d{4}-\d\d-\d\d$/;

// Artículos de una versión de los que se lee el texto para su diferencia; una
// reedición del PDF toca cientos y la página solo muestra los primeros.
export const DIFERENCIAS_MAX = 150;

// Se abre una vez por corrida: la bitácora y el corpus leen el mismo clon.
let historico;
export const clonHistorico = () => (historico ??= abrirHistorico());

async function abrirHistorico() {
  const { dir } = await clon(REPO_VERSIONES);
  // El clon de un repo de datos solo trae `main`; los tags se piden aparte.
  if (!process.env.REPOS_DATOS) await git(dir, ["fetch", "--quiet", "--prune", "origin", "+refs/tags/*:refs/tags/*"]);
  return { dir };
}

async function leerHistorico() {
  const { dir } = await clonHistorico();
  const refs = (await git(dir, ["for-each-ref", "--format=%(refname)", "refs/tags"]))
    .toString("utf8")
    .split("\n")
    .filter((r) => TAG_VERSION.test(r));
  if (!refs.length) return { repo: REPO_VERSIONES, commits: [] };
  const log = await git(dir, [
    "log",
    "--no-merges",
    "--no-renames",
    "--name-status",
    "--format=%x1e%H%x1f%P%x1f%cI%x1f%s%x1f%b%x1f%(trailers:only,unfold)",
    ...refs,
  ]);
  // En la cadena de una ley, lo que una versión quita es un archivo que ya
  // no está en esa copia, no un artículo derogado.
  const commits = parsearLog(log.toString("utf8"), REPO_VERSIONES)
    .filter((c) => c.documento && c.verificacion === "archivado" && c.publicaciones.length)
    .map((c) => ({ ...c, tipo: "version", verificacion: null, retirados: c.derogados, derogados: [], tag: `${c.documento}/${c.publicaciones.at(-1)}` }));
  const ruta = (c, clave) => `${c.documento}/${clave}.md`;
  const pedidos = [];
  for (const c of commits) {
    c.articulosArchivo = c.archivos.filter((a) => a.ruta.startsWith(`${c.documento}/`) && a.ruta.endsWith(".md"));
    c.archivosMetadata = [];
    c.textos = {};
    if (!c.padre) continue;
    for (const clave of articulosDe(c).slice(0, DIFERENCIAS_MAX)) pedidos.push(`${c.padre}:${ruta(c, clave)}`, `${c.sha}:${ruta(c, clave)}`);
  }
  const blobs = await leerBlobs(dir, pedidos);
  for (const c of commits) {
    if (!c.padre) continue;
    for (const clave of articulosDe(c).slice(0, DIFERENCIAS_MAX)) {
      const r = ruta(c, clave);
      c.textos[clave] = { ruta: r, antes: blobs.get(`${c.padre}:${r}`) ?? null, despues: blobs.get(`${c.sha}:${r}`) ?? null };
    }
  }
  return { repo: REPO_VERSIONES, commits };
}

// { [repo]: { ok, datos: { repo, cabeza, commits, nombres } } }, más
// `historico`: { ok, datos: { repo, commits } }.
export async function leerHistorial() {
  const repos = Object.values(REPOS);
  const r = await Promise.all(repos.map((repo) => intentar(() => leerRepo(repo))));
  const historico = await intentar(leerHistorico);
  return { ...Object.fromEntries(repos.map((repo, i) => [repo, r[i]])), [REPO_HISTORICO]: historico };
}
