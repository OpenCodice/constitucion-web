// La bitácora (/bitacora/): las reformas de la ley mexicana tal como quedaron
// en el historial de git de los repos de datos. Todo sale de los trailers de
// cada commit (scripts/lib/historial.mjs) y del texto de sus artículos:
//
//   /bitacora/                      reformas, por fecha de publicación
//   /bitacora/correcciones          correcciones de extracción
//   /bitacora/metadatos             cambios que solo tocaron la metadata
//   /bitacora/altas                 altas y retiros de documentos
//   /bitacora/documentos            todos los documentos con su historia
//   /bitacora/{documento}/          historia de un documento
//   /bitacora/{documento}/{sha12}   un cambio: ficha, artículos y diferencias
//   /bitacora/cambios.json          lo mismo, para máquinas
//   /bitacora/reformas.xml          Atom de las reformas
//
// Los commits `Tipo: indice` (README, registros compartidos) no son cambios de
// ningún documento y no aparecen.
//
// Cada cambio tiene además una clase, que decide dónde se lista y cómo se
// cuenta: su Tipo, salvo los cambios menores. Una corrección sin artículos
// corregidos (antes de que existiera `Tipo: metadatos`) cuenta como
// `metadatos`, y una corrección o cambio de metadatos de los primeros días de
// un documento es un `ajuste` inicial, que se pliega bajo su alta (ver
// ajustesIniciales).
//
// Un documento puede traer su historia completa (una línea del tiempo: un
// commit por publicación desde su texto original, ver `esLinea`). En esos
// commits la fecha es la de `Publicacion`, no hay día de registro, y el alta
// es el texto original, no la entrada al registro.

import {
  tonoMas,
  ORG,
  REPOS,
  ESTADOS,
  conArticulo,
  esc,
  numero,
  plural,
  lista,
  fechaLarga,
  diaMexico,
  sumarDias,
  momento,
  tabla,
  documento as paginaHtml,
} from "./lib/comun.mjs";
import { TIPOS_DOCUMENTO, DIFERENCIAS_MAX, REPO_HISTORICO, REPO_VERSIONES, articulosDe, dirMetadata, esLinea } from "./lib/historial.mjs";
import { diferenciaArticulo, diferenciaTexto, encabezado } from "./lib/diferencias.mjs";
import { vinculosDe } from "./lib/vinculos.mjs";
import { urlVotacion, urlLegislador, urlExpediente, urlSilExpediente } from "./lib/congreso.mjs";
import { ESTILO_HEMICICLO, asientosVotacion, resumenSentidos, svgMini } from "./lib/hemiciclo.mjs";
import { ESTILO_CADENA, cadenaDe, htmlCadena, htmlQuien, htmlVotos, htmlCongresos, votacionPrincipal, conVotosDe } from "./lib/cadena.mjs";
import { cuentas as cuentasVoto, porGrupo } from "./lib/abiertos.mjs";
import { ESTILO_CUADROS, htmlVotacion, leyendaVotos } from "./lib/cuadros.mjs";
import { ESTILO_VIDA, FILAS_VIDA, vidaDocumento, htmlCuadricula, htmlLineaVida, resumenVida } from "./lib/vida.mjs";
import { decretosDelRegistro, tituloSinDecreto } from "./lib/decretos.mjs";

const SITIO = "https://constitucion.app";
const BASE = "/bitacora";

// Etiquetas de artículos que se nombran en una línea antes de resumir con la
// cuenta, como en el título de los commits.
const EN_LINEA = 8;

// La diferencia se muestra para a lo más DIFERENCIAS_MAX artículos por
// cambio; los demás se enlazan a GitHub. Una corrección grande toca un centenar.

const REFORMAS_EN_ATOM = 50;
// De un documento con su historia completa no se sabe cuándo se registró cada
// reforma: en el Atom solo entran las publicadas en el último año, para que
// una historia de un siglo no llegue a los lectores como novedad.
const DIAS_NOVEDAD = 365;

const NOMBRE_TIPO = {
  reforma: "Reforma",
  erratas: "Fe de erratas",
  correccion: "Corrección de extracción",
  alta: "Alta",
  retiro: "Retiro",
  metadatos: "Metadatos",
};
const NOMBRE_CLASE = { ...NOMBRE_TIPO, ajuste: "Ajuste inicial", version: "Versión anterior" };

// Ventana de los ajustes iniciales, en días desde el commit de alta. Al dar de
// alta un corpus se publicaba cada ley y en las horas siguientes se mejoraba
// el parser con lo que mostraba la verificación: esas correcciones son parte
// de la puesta en marcha, no de un texto que ya se consultaba. En el
// historial caen todas en menos de un día; las siguientes son de meses
// después, así que una semana las separa sin ambigüedad.
const DIAS_AJUSTE = 7;

// Orden de los repos cuando un mismo documento está en dos: leyes-federales
// es el registro general; fiscal-mexicano, el corpus especializado.
const ORDEN_REPOS = [REPOS.cpeum, REPOS.estatales, REPOS.federales, REPOS.fiscal];

const NOMBRES_ESTADOS = Object.fromEntries(ESTADOS);

const gh = (repo, resto = "") => `https://github.com/${ORG}/${repo}${resto}`;
const urlCommit = (c) => gh(c.repo, `/commit/${c.sha}`);
const urlDocumento = (doc) => `${BASE}/${doc}/`;
const urlCambio = (c) => `${BASE}/${c.documento}/${c.id}`;
const urlDecreto = (d) => `${BASE}/decretos/${d.id}`;

const mesLargo = (dia) =>
  new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${dia}T00:00:00Z`));

// ------------------------------------------------------------------ modelo

function nombreDocumento(doc, historial) {
  if (doc === "cpeum") return { nombre: "Constitución Política de los Estados Unidos Mexicanos", sigla: "CPEUM", corpus: "cpeum" };
  if (doc.endsWith("/constitucion")) {
    const estado = doc.split("/")[0];
    const entidad = NOMBRES_ESTADOS[estado] ?? estado;
    return { nombre: `Constitución de ${conArticulo(entidad)}`, sigla: entidad, corpus: "estatal", entidad };
  }
  if (doc.includes("/")) {
    // Otra ley de un estado: 'jalisco/codigo-civil', con el nombre de fuentes.json.
    const estado = doc.split("/")[0];
    const entidad = NOMBRES_ESTADOS[estado] ?? estado;
    const n = historial[REPOS.estatales]?.ok && historial[REPOS.estatales].datos.nombres[doc];
    return { nombre: n?.nombre ?? doc, sigla: n?.sigla ?? doc, corpus: "estatal-ley", entidad };
  }
  for (const repo of [REPOS.federales, REPOS.fiscal]) {
    const n = historial[repo]?.ok && historial[repo].datos.nombres[doc];
    if (n?.nombre) return { nombre: n.nombre, sigla: n.sigla ?? doc.toUpperCase(), corpus: repo };
  }
  return { nombre: doc.toUpperCase(), sigla: doc.toUpperCase(), corpus: REPOS.federales };
}

// Etiqueta corta de un artículo: «82», «10 Bis», «Regla 2.1.1». Sale del
// encabezado de su archivo; si no lo hay, de su clave.
function etiquetaCorta(clave, texto) {
  const e = encabezado(texto?.despues) ?? encabezado(texto?.antes);
  if (!e) return clave;
  return e.replace(/^Art[íi]culo\s+/i, "").replace(/[.\s]+$/, "") || e;
}

// Cómo se llama la publicación en el título del commit, sin la sigla del
// documento ni la fecha: «Fe de errata», «Aclaración», «Constitución de 1917».
function nombreEnTitulo(c, sigla) {
  const t = (c.titulo ?? "").split(" (")[0].trim();
  return sigla && t.endsWith(` ${sigla}`) ? t.slice(0, -sigla.length - 1).trim() : t;
}

// Para ordenar en el tiempo: el momento del commit o, en una línea del
// tiempo, el día de su publicación.
const cuando = (c) => (c.linea ? c.dia : c.fecha);

// Las fechas de reforma de un documento con su historia completa, de sus
// commits de reforma: fecha → artículos, con la forma de reformas.json.
function reformasDelHistorial(d) {
  const porFecha = new Map();
  for (const c of d.cambios) {
    if (c.tipo !== "reforma") continue;
    for (const f of c.publicaciones) {
      if (!porFecha.has(f)) porFecha.set(f, new Set());
      for (const k of articulosDe(c)) porFecha.get(f).add(k);
    }
  }
  return [...porFecha]
    .map(([fecha, claves]) => ({ fecha, articulos: claves.size, claves: [...claves].sort() }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

const clavePublicacion = (c) => (c.publicaciones.length ? `${c.documento}|${c.tipo}|${c.publicaciones.join(",")}` : null);

export function modelo(historial) {
  const cambios = [];
  for (const repo of ORDEN_REPOS) {
    const r = historial[repo];
    if (!r?.ok) continue;
    for (const c of r.datos.commits) {
      if (!c.documento || !TIPOS_DOCUMENTO.includes(c.tipo)) continue;
      const linea = esLinea(c);
      const registrado = linea ? null : diaMexico(c.fecha);
      cambios.push({
        ...c,
        retirados: c.retirados ?? [],
        decretos: c.decretos ?? [],
        decretoFuentes: c.decretoFuentes ?? [],
        decretoSha256: c.decretoSha256 ?? [],
        transitorios: c.transitorios ?? [],
        transitoriosSinLeer: c.transitoriosSinLeer ?? [],
        id: c.sha.slice(0, 12),
        linea,
        // El día del cambio: cuándo se registró o, en una línea del tiempo,
        // cuándo se publicó. `registrado` solo existe en el primer caso.
        dia: registrado ?? c.publicaciones.at(-1) ?? diaMexico(c.fecha),
        registrado,
        etiquetas: Object.fromEntries(articulosDe(c).map((k) => [k, etiquetaCorta(k, c.textos[k])])),
      });
    }
  }

  // La misma ley está en fiscal-mexicano y leyes-federales con la misma clave
  // a propósito; su reforma o alta es un solo hecho, aunque quede en dos
  // commits. Se agrupan por (Documento, Tipo, Publicacion), uno por repo: el
  // índice muestra uno y la página de cada commit enlaza al otro.
  const grupos = new Map();
  const grupoDe = new Map();
  for (const c of cambios) {
    const k = clavePublicacion(c);
    if (!k) continue;
    const g = grupos.get(k);
    if (!g) grupos.set(k, [c]);
    else if (!g.some((o) => o.repo === c.repo)) g.push(c);
    else continue;
    grupoDe.set(c, grupos.get(k));
  }
  for (const c of cambios) {
    const g = grupoDe.get(c) ?? [c];
    c.otros = g.filter((o) => o !== c);
    // El primero en registrarse representa al grupo.
    c.principal = [...g].sort((a, b) => cuando(a).localeCompare(cuando(b)))[0] === c;
  }

  const documentos = new Map();
  for (const c of cambios) {
    if (!documentos.has(c.documento)) {
      documentos.set(c.documento, {
        clave: c.documento,
        ...nombreDocumento(c.documento, historial),
        repos: new Set(),
        cambios: [],
        reformasAnteriores: null,
        indice: null,
      });
    }
    const d = documentos.get(c.documento);
    d.repos.add(c.repo);
    d.cambios.push(c);
    d.reformasAnteriores ??= historial[c.repo].datos.reformas[c.documento] ?? null;
    d.indice ??= historial[c.repo].datos.articulos?.[c.documento] ?? null;
  }
  for (const d of documentos.values()) {
    // Del más reciente al más antiguo; los del mismo momento, en el orden del
    // log de su repo (dos decretos del mismo día, los commits anteriores a 1970).
    d.cambios.sort((a, b) => cuando(b).localeCompare(cuando(a)) || (a.repo === b.repo ? a.orden - b.orden : 0));
    d.linea = d.cambios.some((c) => c.linea && c.tipo === "alta");
    if (d.linea) d.reformasAnteriores = reformasDelHistorial(d);
    // Retirado si su último cambio en cada repo donde estuvo es un retiro.
    d.retirado = [...d.repos].every((repo) => d.cambios.find((c) => c.repo === repo).tipo === "retiro");
    for (const c of d.cambios) {
      c.doc = d;
      c.original = c.linea && c.tipo === "alta";
      c.nombrePropio = c.tipo === "erratas" || c.original ? nombreEnTitulo(c, d.sigla) || null : null;
    }
    ajustesIniciales(d);
    d.vida = vidaDocumento(d.reformasAnteriores, d.indice);
  }

  const versiones = versionesAnteriores(historial[REPO_HISTORICO], documentos);

  const fallas = Object.entries(historial)
    .filter(([, r]) => !r.ok)
    .map(([repo, r]) => ({ repo, error: r.error }));
  return { cambios, documentos, versiones, fallas };
}

// Las versiones del histórico de cada documento vigente, anteriores a la
// versión con que se dio de alta: de ahí en adelante su historia ya está en
// sus cambios (la misma (Documento, Publicacion) no sale dos veces). No
// entran en `cambios`: no las verificó la vigilancia y no cuentan como
// reformas registradas. Su página se nombra por su fecha de publicación,
// porque los tags de versión se regeneran y sus sha cambian.
function versionesAnteriores(historico, documentos) {
  const versiones = [];
  for (const d of documentos.values()) d.versiones = [];
  if (!historico?.ok) return versiones;
  for (const c of historico.datos.commits) {
    const d = documentos.get(c.documento);
    const publicacion = c.publicaciones.at(-1);
    if (!d || d.retirado || !publicacion) continue;
    const alta = d.cambios.at(-1);
    if (publicacion >= (alta.publicaciones.at(-1) ?? alta.dia)) continue;
    const v = {
      ...c,
      id: `v${publicacion}`,
      dia: publicacion,
      clase: "version",
      primera: !c.padre,
      doc: d,
      otros: [],
      principal: false,
      menor: false,
      alta: null,
      etiquetas: Object.fromEntries(articulosDe(c).map((k) => [k, etiquetaCorta(k, c.textos[k])])),
    };
    d.versiones.push(v);
    versiones.push(v);
  }
  for (const d of documentos.values()) d.versiones.sort((a, b) => b.dia.localeCompare(a.dia));
  return versiones;
}

// Una corrección o un cambio de metadatos es un ajuste inicial si es del mismo
// repo que el alta más reciente anterior a él, a lo más DIAS_AJUSTE días
// después de ella por fecha de commit y antes de cualquier reforma del
// documento posterior al alta (una corrección después de una reforma ya
// corrige lo que se publicó de ella). Sin commit de alta no hay plegado. El
// orden se toma del log de cada repo, porque las fechas pueden repetirse.
function ajustesIniciales(d) {
  for (const c of d.cambios) {
    c.menor = c.tipo === "metadatos" || (c.tipo === "correccion" && !c.corregidos.length);
    c.alta = null;
    if (c.tipo === "alta") c.ajustes = [];
  }
  for (const c of d.cambios) {
    if (c.tipo !== "correccion" && c.tipo !== "metadatos") continue;
    const delRepo = d.cambios.filter((x) => x.repo === c.repo);
    const alta = delRepo.filter((x) => x.tipo === "alta" && x.orden > c.orden).sort((a, b) => a.orden - b.orden)[0];
    if (!alta) continue;
    const dias = (Date.parse(c.fecha) - Date.parse(alta.fecha)) / 86_400_000;
    const reformaEntre = delRepo.some((x) => x.tipo === "reforma" && x.orden < alta.orden && x.orden > c.orden);
    if (dias <= DIAS_AJUSTE && !reformaEntre) {
      c.alta = alta;
      alta.ajustes.push(c);
    }
  }
  for (const c of d.cambios) {
    c.clase = c.alta ? "ajuste" : c.menor ? "metadatos" : c.tipo;
    c.ajustes?.sort((a, b) => b.orden - a.orden);
  }
}

// Clase de cada commit por su sha, para quien cuenta cambios fuera de la
// bitácora (/estado).
export const clasesPorSha = (m) => new Map(m.cambios.map((c) => [c.sha, c.clase]));

// ------------------------------------------------------------------ piezas

const fechaPublicacion = (c) => c.publicaciones.at(-1) ?? null;

// Orden de las reformas: por fecha de publicación y, entre las del mismo día,
// por registro. Una reforma vieja que se registra hoy (al reconstruir la
// historia de un documento) no es una reforma reciente.
const porPublicacion = (a, b) =>
  (fechaPublicacion(b) ?? b.dia).localeCompare(fechaPublicacion(a) ?? a.dia) || b.fecha.localeCompare(a.fecha);

function textoArticulos(c, claves) {
  if (claves.length > EN_LINEA) return plural(claves.length, "artículo", "artículos");
  const ets = claves.map((k) => esc(c.etiquetas[k] ?? k));
  return `${claves.length === 1 ? "art." : "arts."} ${lista(ets)}`;
}

const nombreArchivo = (c, a) => a.ruta.slice(dirMetadata(c.documento).length);

function textoArchivos(c) {
  const as = c.archivosMetadata;
  if (as.length > EN_LINEA) return plural(as.length, "archivo", "archivos");
  return lista(as.map((a) => esc(nombreArchivo(c, a))));
}

// Qué hizo el cambio, en una línea.
function resumenCambio(c) {
  if (c.tipo === "version" && c.primera) {
    return `Primera versión reconstruida, con ${plural(c.articulosArchivo.length, "artículo", "artículos")}`;
  }
  if (c.tipo === "reforma" || c.tipo === "version") {
    const partes = [
      [c.adicionados, "adiciona"],
      [c.modificados, "modifica"],
      [c.derogados, "deroga"],
      [c.retirados ?? [], "retira"],
    ]
      .filter(([l]) => l.length)
      .map(([l, verbo]) => `${verbo} ${textoArticulos(c, l)}`);
    const t = partes.join("; ") || (c.tipo === "version" ? "no cambia el texto de ningún artículo" : "solo cambió la metadata");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (c.tipo === "erratas") {
    const claves = articulosDe(c);
    return claves.length ? `Corrige el texto publicado de ${textoArticulos(c, claves)}` : "No cambia el texto de ningún artículo";
  }
  if (c.tipo === "correccion" && c.corregidos.length) return `Corrige la lectura de ${textoArticulos(c, c.corregidos)}`;
  if (c.menor) return `Solo cambió la metadata${c.archivosMetadata.length ? `: ${textoArchivos(c)}` : ""}`;
  const n = c.articulosArchivo.filter((a) => a.estado === (c.tipo === "alta" ? "A" : "D")).length;
  if (c.original) return `Texto original, con ${plural(n, "artículo", "artículos")}`;
  return c.tipo === "alta" ? `Entra con ${plural(n, "artículo", "artículos")}` : `Sale con ${plural(n, "artículo", "artículos")}`;
}

// El nombre de lo que es el cambio: su clase, salvo una fe de erratas (o
// aclaración), que lleva el de su título, y el texto original de un documento.
const nombreClase = (c) => (c.tipo === "erratas" ? (c.nombrePropio ?? NOMBRE_TIPO.erratas) : c.original ? "Texto original" : NOMBRE_CLASE[c.clase]);

const etiquetaTipo = (c) => `<span class="tipo t-${c.clase}">${esc(nombreClase(c))}</span>`;

// Los ajustes iniciales de un alta, en una línea de enlaces.
function lineaAjustes(c) {
  if (!c.ajustes?.length) return "";
  const enlaces = c.ajustes.map(
    (a) => `<a href="${esc(urlCambio(a))}">${a.corregidos.length ? plural(a.corregidos.length, "artículo", "artículos") : "metadata"}</a>`,
  );
  return `\n<p class="c-datos">${c.ajustes.length === 1 ? "Ajuste inicial" : `${numero(c.ajustes.length)} ajustes iniciales`}: ${enlaces.join(", ")}</p>`;
}

const medioYFecha = (c) => {
  const f = fechaPublicacion(c);
  return f ? `${esc(c.medio ?? "")} <span class="fecha">${fechaLarga(f)}</span>`.trim() : "";
};

// Fila de una lista de cambios. `conDocumento` cuando la lista mezcla
// documentos; `fecha` elige si se muestra la de publicación o la de registro.
function filaCambio(c, { conDocumento = true, fecha = "registro" } = {}) {
  const publicada = fechaPublicacion(c) && (fecha === "publicacion" || c.tipo === "reforma" || c.linea);
  const cuando = publicada ? medioYFecha(c) : `Registrado el <span class="fecha">${fechaLarga(c.dia)}</span>`;
  const extra = [];
  if (c.decretos.length) extra.push(`${c.tipo === "erratas" ? "del " : ""}${c.decretos.length === 1 ? "decreto" : "decretos"} ${lista(c.decretos.map(esc))}`);
  if (publicada && c.registrado) extra.push(`registrado el <span class="fecha">${fechaLarga(c.registrado)}</span>`);
  else if (!publicada && fechaPublicacion(c) && c.tipo === "alta") extra.push(`versión ${medioYFecha(c)}`);
  if (c.doc.repos.size > 1) extra.push(esc(c.repo));
  if (c.otros.length) extra.push(`también en ${lista(c.otros.map((o) => esc(o.repo)))}`);
  return `<li class="cambio">
<p class="c-titulo">${etiquetaTipo(c)} <a href="${esc(urlCambio(c))}">${conDocumento ? esc(c.doc.nombre) : cuando}</a></p>
<p class="c-datos">${conDocumento ? `${cuando} · ` : ""}${resumenCambio(c)}${extra.length ? ` · ${extra.join(" · ")}` : ""}</p>${lineaAjustes(c)}
</li>`;
}

const listaCambios = (cs, opciones) => `<ul class="cambios">\n${cs.map((c) => filaCambio(c, opciones)).join("\n")}\n</ul>`;

function agrupar(cs, clave) {
  const g = new Map();
  for (const c of cs) {
    const k = clave(c);
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(c);
  }
  return [...g.entries()];
}

const PESTAÑAS = [
  ["", "Reformas"],
  ["/correcciones", "Correcciones"],
  ["/altas", "Altas y retiros"],
  ["/documentos", "Documentos"],
  ["/decretos/", "Decretos"],
];

function pestañas(actual, cuentas) {
  return `<nav class="pestañas" aria-label="Vistas de la bitácora">${PESTAÑAS.map(
    ([ruta, nombre]) =>
      `<a href="${BASE}${ruta || "/"}"${ruta === actual ? ' aria-current="page"' : ""}>${nombre} <span class="cuenta">${numero(cuentas[ruta])}</span></a>`,
  ).join("")}</nav>`;
}

const avisoFallas = (fallas) =>
  fallas.length
    ? `<p class="aviso">No se pudo leer el historial de ${lista(fallas.map((f) => `${esc(f.repo)} (${esc(f.error)})`))}; sus cambios faltan en esta versión de la página.</p>`
    : "";

const ESTILO = `
:root { --puesto: var(--cambio); --quitado: var(--en-contra); --puesto-f: var(--agregado-fondo); --quitado-f: var(--quitado-fondo); }
.pestañas { display: flex; flex-wrap: wrap; gap: 0.3em 1.2em; margin: 0 0 2rem; font-size: 0.9em; }
.pestañas a { text-decoration: none; }
.pestañas a[aria-current="page"] { text-decoration: underline; text-decoration-thickness: 2px; }
.cuenta { color: var(--tenue); font-size: 0.85em; font-variant-numeric: tabular-nums; }
.cambios { list-style: none; padding: 0; margin: 0 0 2rem; }
.cambio { margin: 0; padding: 0.7rem 0; border-bottom: 1px solid var(--linea); }
.c-titulo { margin: 0; font-size: 0.95em; line-height: 1.35; }
.c-datos { margin: 0.15rem 0 0; font-size: 0.75em; line-height: 1.5; color: var(--tenue); }
.fecha { white-space: nowrap; }
.tipo { display: inline-block; margin-right: 0.35em; padding: 0 0.45em; border: 1px solid var(--linea); border-radius: 3px;
  font-size: 0.7em; font-weight: 500; line-height: 1.6; vertical-align: 0.12em; white-space: nowrap; color: var(--tenue); }
.t-reforma { color: var(--texto); border-color: var(--texto); }
h3.grupo { margin: 2rem 0 0.2rem; font-size: 0.85em; font-weight: 600; text-transform: capitalize; }
.ficha { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 0.35em 1.2em; margin: 0 0 2rem; font-size: 0.85em; }
.ficha dt { color: var(--tenue); }
.ficha dd { margin: 0; overflow-wrap: anywhere; }
.ficha code { font-size: 0.85em; }
.sobre { margin: -2.5rem 0 1.25rem; font-size: 0.9em; color: var(--tenue); }
.articulos { padding-left: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 0.2em 0.9em; font-size: 0.9em; }
.articulos li { margin: 0; }
.articulo { margin: 2.5rem 0 0; }
.articulo h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.2em 0.8em; margin: 0 0 0.6rem; font-size: 0.95em; }
.articulo h3 .enlaces { font-size: 0.8em; font-weight: 400; color: var(--tenue); }
.dif { font-size: 0.89em; }
.dif p { margin: 0 0 0.4em; padding: 0.55em 0.8em; border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dif .enc { font-weight: 600; }
.dif .nota { font-style: italic; color: var(--tenue); font-size: 0.92em; }
.dif .igual { color: var(--tenue); }
.dif .omitidos { color: var(--tenue); font-size: 0.85em; }
.dif .omitidos::before { content: "⋯ "; }
.dif .puesto { background: var(--agregado-fondo); color: var(--agregado-texto); }
.dif .puesto::before { content: "+"; margin-right: 0.6em; font-family: var(--mono); }
.dif .quitado { background: var(--quitado-fondo); color: var(--quitado-texto); text-decoration: line-through; }
.dif .quitado::before { content: "−"; display: inline-block; margin-right: 0.6em; font-family: var(--mono); text-decoration: none; }
.dif .mod { background: var(--superficie); }
ins { border-radius: 2px; background: var(--agregado-fondo); color: var(--agregado-texto); text-decoration: none; }
del { border-radius: 2px; background: var(--quitado-fondo); color: var(--quitado-texto); text-decoration: line-through; }
ins::before, ins::after, del::before, del::after {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
ins::before { content: " [texto nuevo: "; } del::before { content: " [texto quitado: "; }
ins::after, del::after { content: "] "; }
.muestra { padding: 0 0.25em; }
.vecinos { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; font-size: 0.85em; }
.anteriores { font-size: 0.85em; }
.anteriores summary { cursor: pointer; }
.anteriores ul { list-style: none; padding: 0; margin: 0.8rem 0 0; }
.anteriores li { margin: 0 0 0.3em; }
.archivos { padding-left: 1.2em; font-size: 0.85em; overflow-wrap: anywhere; }
.docs-b { list-style: none; padding: 0; margin: 0 0 2rem; }
.docs-b li { margin: 0; padding: 0.55rem 0; border-bottom: 1px solid var(--linea); }
.docs-b .c-titulo a { text-decoration: none; } .docs-b .c-titulo a:hover { text-decoration: underline; }
.iniciativas { padding-left: 1.2em; font-size: 0.85em; }
.iniciativas li { margin: 0 0 0.5em; }
.proceso h4 { margin: 1.5rem 0 0.6rem; font-size: 0.8em; font-weight: 600; }
.evidencia { margin-top: 0.3em; font-size: 0.9em; color: var(--tenue); }
.evidencia summary { cursor: pointer; }
.evidencia ul { padding-left: 1.2em; margin: 0.4em 0; }
.decretos { list-style: none; padding: 0; margin: 0 0 2rem; }
.decretos li { display: grid; grid-template-columns: 7.5rem minmax(0, 1fr); gap: 0.1rem 1rem; margin: 0; padding: 0.7rem 0; border-bottom: 1px solid var(--linea); align-items: baseline; }
.decretos .f { grid-row: span 2; color: var(--tenue); font-size: 0.8em; font-variant-numeric: tabular-nums; }
.decretos .q { font-size: 0.95em; line-height: 1.35; }
.decretos .d { grid-column: 2; font-size: 0.75em; line-height: 1.5; color: var(--tenue); }
.decretos .si { color: var(--a-favor); font-weight: 600; font-variant-numeric: tabular-nums; }
.decretos .no { color: var(--quitado); font-weight: 600; font-variant-numeric: tabular-nums; }
@media (max-width: 40rem) { .decretos li { grid-template-columns: minmax(0, 1fr); } .decretos .f { grid-row: auto; } .decretos .d { grid-column: 1; } }
.titulo-dof { font-size: 0.85em; color: var(--tenue); }
.ley-intro .botones { margin-top: 1.5rem; }
.ley-articulos { margin-top: 3rem; }
.ley-articulos .nota { max-width: 47.5rem; margin: 0.75rem auto 0; }
.ley-reforma h3 { margin: 0 0 0.75rem; font-size: 1.44em; font-weight: 600; line-height: 1.2; letter-spacing: -0.015em; }
.ley-reforma h3 a { color: inherit; text-decoration: none; }
.ley-reforma h3 a:hover { text-decoration: underline; text-decoration-thickness: 1px; }
.art-cambio { margin: 0 0 0.875rem; font-size: 1.11em; font-weight: 600; letter-spacing: -0.01em; }
`;

function pagina({ titulo, h1, descripcion, cuerpo, generada, url, tarjeta, tipo, sobre = "", markdown, jsonld }) {
  const html = paginaHtml({
    ruta: `${BASE}/`,
    url,
    tarjeta,
    tipo,
    titulo: `${titulo} — OpenCodice`,
    h1,
    descripcion,
    // Cada página lleva solo el estilo de lo que muestra; el script de los
    // hemiciclos, solo si tiene uno interactivo.
    estilo: [
      ESTILO,
      cuerpo.includes('class="mini-svg') || cuerpo.includes('class="hemiciclo"') ? ESTILO_HEMICICLO : "",
      cuerpo.includes('class="tira"') || cuerpo.includes('class="estados"') ? ESTILO_CADENA : "",
      cuerpo.includes('class="cuadricula"') || cuerpo.includes('class="vida-c"') ? ESTILO_VIDA : "",
      cuerpo.includes('class="votacion') || cuerpo.includes('class="cronologia"') ? ESTILO_CUADROS : "",
    ].join(""),
    cabeza: [
      `<link rel="alternate" type="application/atom+xml" href="${BASE}/reformas.xml" title="Reformas registradas en OpenCodice" />`,
      markdown ? `<link rel="alternate" type="text/markdown" href="${markdown}" title="Esta página en Markdown" />` : "",
      jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>` : "",
      cuerpo.includes('<figure class="hemiciclo"') ? '<script src="/hemiciclo.js" defer></script>' : "",
    ]
      .filter(Boolean)
      .join("\n    "),
    cuerpo: `${sobre}${cuerpo}`,
    pie: `<p>
          <a href="${BASE}/">Bitácora</a> · <a href="${BASE}/metadatos">Cambios de metadatos</a> · <a href="/leyes">Qué leyes hay</a> · <a href="/estado">Status del sistema</a> ·
          <a href="${BASE}/reformas.xml">Atom de las reformas</a> · <a href="${BASE}/cambios.json">cambios.json</a>
        </p>
        <p>Generada el ${momento(generada)} del historial de git de los repos de datos. No sustituye a la publicación oficial ni es asesoría legal.</p>`,
  });
  const alterno = `<link rel="alternate" type="application/atom+xml" href="${BASE}/reformas.xml" title="Reformas — OpenCodice" />`;
  return html.replace("</head>", `  ${alterno}\n  </head>`);
}

// ------------------------------------------------------------------ índices

function cuentas(m) {
  const principales = m.cambios.filter((c) => c.principal);
  return {
    "": principales.filter((c) => c.tipo === "reforma").length,
    "/correcciones": m.cambios.filter((c) => c.clase === "correccion").length,
    "/altas": principales.filter((c) => c.tipo === "alta" || c.tipo === "retiro").length,
    "/documentos": m.documentos.size,
    "/decretos/": m.decretos?.length ?? 0,
  };
}

const INTRO = `<p>
  Cada cambio al texto de la ley que registró OpenCodice, con los artículos que tocó y la
  diferencia exacta de su texto. Sale del historial de git de los repositorios de datos: cada
  commit es un cambio a un documento y lleva datos que escribe un programa (qué documento, qué
  tipo de cambio, cuándo se publicó y qué artículos), no una persona ni una IA.
</p>`;

function indiceReformas(m, generada) {
  const reformas = m.cambios
    .filter((c) => (c.tipo === "reforma" || c.tipo === "erratas") && c.principal)
    .sort(porPublicacion);
  const porAño = agrupar(reformas, (c) => (fechaPublicacion(c) ?? c.dia).slice(0, 4));
  const erratas = reformas.some((c) => c.tipo === "erratas");
  const completos = [...m.documentos.values()].filter((d) => d.linea);
  const historia = completos.length
    ? `${completos.length === 1 ? "Un documento tiene" : `${numero(completos.length)} documentos tienen`} su historia completa desde su publicación original
  (${lista(completos.map((d) => `<a href="${esc(urlDocumento(d.clave))}">${esc(d.nombre)}</a>`))}): cada reforma es un commit, y cada uno dice si su texto se extrajo del PDF
  de la Cámara de Diputados o se reconstruyó decreto por decreto. La historia de los demás empieza
  en su alta: de sus reformas anteriores`
    : `La historia de cada documento empieza en su alta. De las reformas anteriores`;
  const cuerpo = `${INTRO}
${pestañas("", cuentas(m))}
${avisoFallas(m.fallas)}
<p>
  Las reformas${erratas ? " y las fes de erratas que las corrigen" : ""}, por la fecha en que se publicaron en el Diario Oficial o en el periódico oficial
  del estado. ${historia}
  se conoce la fecha y, en las leyes federales desde 2006, las versiones del texto que se conservan,
  en la página de cada documento; de las federales más recientes, su
  <a href="${BASE}/decretos/">decreto</a> con su proceso legislativo.
</p>
${
  porAño.length
    ? porAño.map(([año, cs]) => `<h3 class="grupo" id="a${año}">${año}</h3>\n${listaCambios(cs, { fecha: "publicacion" })}`).join("\n")
    : '<p class="tenue">Todavía no hay reformas registradas.</p>'
}`;
  return pagina({
    url: `${BASE}/`,
    titulo: "Bitácora",
    h1: "Bitácora de reformas",
    descripcion: "Las reformas a la ley mexicana registradas en OpenCodice, con los artículos que cambiaron y la diferencia de su texto.",
    cuerpo,
    generada,
  });
}

function indicePorMes(m, generada, { ruta, filtro, titulo, h1, texto, descripcion }) {
  const cs = m.cambios
    .filter(filtro)
    .sort((a, b) => cuando(b).localeCompare(cuando(a)));
  const porMes = agrupar(cs, (c) => c.dia.slice(0, 7));
  const cuerpo = `${INTRO}
${pestañas(ruta, cuentas(m))}
${avisoFallas(m.fallas)}
${texto}
${porMes.map(([mes, g]) => `<h3 class="grupo">${esc(mesLargo(`${mes}-01`))}</h3>\n${listaCambios(g)}`).join("\n") || '<p class="tenue">Ninguno.</p>'}`;
  return pagina({ url: `${BASE}${ruta}`, titulo, h1, descripcion, cuerpo, generada });
}

const GRUPOS_DOCUMENTOS = [
  ["cpeum", "La Constitución"],
  ["estatal", "Constituciones de los estados"],
  ["estatal-ley", "Leyes de los estados"],
  [REPOS.federales, "Leyes federales"],
  [REPOS.fiscal, "Legislación fiscal"],
];

function indiceDocumentos(m, generada) {
  const docs = [...m.documentos.values()];
  const bloques = GRUPOS_DOCUMENTOS.map(([corpus, nombre]) => {
    const ds = docs
      .filter((d) => (d.corpus === corpus))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    if (!ds.length) return "";
    return `<h3 class="grupo">${esc(nombre)}</h3>
<ul class="docs-b">
${ds
  .map((d) => {
    const n = (t) => d.cambios.filter((c) => c.clase === t).length;
    const datos = [
      n("reforma") ? plural(n("reforma"), "reforma", "reformas") : "sin reformas registradas",
      n("erratas") ? plural(n("erratas"), "fe de erratas", "fes de erratas") : "",
      n("correccion") ? plural(n("correccion"), "corrección", "correcciones") : "",
      d.retirado ? "retirado" : "",
      d.versiones?.length ? `${plural(d.versiones.length, "versión anterior", "versiones anteriores")}, desde ${d.versiones.at(-1).dia.slice(0, 4)}` : "",
      `último cambio el <span class="fecha">${fechaLarga(d.cambios[0].dia)}</span>`,
    ].filter(Boolean);
    return `<li><p class="c-titulo"><a href="${esc(urlDocumento(d.clave))}">${esc(d.nombre)}</a></p><p class="c-datos">${datos.join(" · ")}</p></li>`;
  })
  .join("\n")}
</ul>`;
  }).join("\n");
  const cuerpo = `${INTRO}
${pestañas("/documentos", cuentas(m))}
${avisoFallas(m.fallas)}
<p>Cada documento con su historia: su alta, sus reformas y las correcciones de su extracción.${
  m.versiones?.length
    ? ` De ${plural(docs.filter((d) => d.versiones?.length).length, "documento", "documentos")} se conservan además ${plural(m.versiones.length, "versión anterior", "versiones anteriores")} a su alta, reconstruidas de copias archivadas del PDF oficial; cada página dice cuáles y de qué fechas de reforma no hay copia.`
    : ""
}</p>
${bloques}`;
  return pagina({
    url: `${BASE}/documentos`,
    titulo: "Documentos en la bitácora",
    h1: "Bitácora: documentos",
    descripcion: "La historia de cada documento de OpenCodice: su alta, sus reformas y las correcciones de su extracción.",
    cuerpo,
    generada,
  });
}

// ------------------------------------------------------------------ documento

function textoVigente(d) {
  const repo = [...d.repos][0];
  const ruta = d.clave === "cpeum" ? "articulos" : d.corpus.startsWith("estatal") ? `${d.clave}/articulos` : d.clave;
  return { repo, ruta };
}

function reformasAnteriores(d) {
  const r = d.reformasAnteriores;
  const alta = d.cambios.at(-1);
  if (!r?.length) return "";
  const antes = r.filter((x) => x.fecha <= (fechaPublicacion(alta) ?? alta.dia));
  if (!antes.length) return "";
  const conVersion = new Map((d.versiones ?? []).map((v) => [v.dia, v]));
  const porAño = agrupar([...antes].reverse(), (x) => x.fecha.slice(0, 4));
  return `<h2 id="anteriores">Antes de su alta</h2>
<p>
  Su texto anota ${plural(antes.length, "fecha de reforma anterior", "fechas de reforma anteriores")} a su alta,
  de ${fechaLarga(antes[0].fecha)} a ${fechaLarga(antes.at(-1).fecha)}. ${
    conVersion.size
      ? `De ${numero(antes.filter((x) => conVersion.has(x.fecha)).length)} se conserva <a href="#versiones">la versión del texto</a>, enlazada en su fecha; de las demás solo se conoce la fecha.`
      : "No están como cambios: de ellas solo se conoce la fecha."
  }
</p>
<details class="anteriores">
<summary>Ver las fechas</summary>
<ul>
${porAño
  .map(
    ([año, xs]) =>
      `<li><strong>${año}</strong>: ${xs
        .reverse()
        .map((x) => {
          const dia = esc(new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${x.fecha}T00:00:00Z`)));
          const v = conVersion.get(x.fecha);
          return `${v ? `<a href="${esc(urlCambio(v))}"><span class="fecha">${dia}</span></a>` : `<span class="fecha">${dia}</span>`} (${plural(x.articulos, "art.", "arts.")})`;
        })
        .join(", ")}</li>`,
  )
  .join("\n")}
</ul>
</details>`;
}

const frasesVoto = (c) =>
  lista(
    [
      [c.a_favor, "a favor", "a favor"],
      [c.en_contra, "en contra", "en contra"],
      [c.abstenciones, "abstención", "abstenciones"],
    ]
      .filter(([n], i) => n || i < 2)
      .map(([n, uno, varios]) => `${numero(n)} ${n === 1 ? uno : varios}`),
  );

const esSenado = (nombre) => /senad/i.test(nombre ?? "");
const nombreCamara = (nombre) => (esSenado(nombre) ? "Senado" : nombre);

// Los artículos del documento, uno por cuadro, por número de reformas (de las
// notas de reforma de su texto vigente o, si su historia está completa, de
// sus commits de reforma) y con borde los de su última reforma.
// Sin reformas.json no hay figura.
function seccionCuadricula(d, ultima) {
  if (!d.vida) return "";
  const original = d.vida.omitidas ? " Las fechas de 1917 son la publicación original y no se cuentan." : "";
  const tocados = new Set(ultima ? articulosDe(ultima) : []);
  const enlace = d.retirado || !d.vida.conIndice ? null : (clave) => `/ley/${d.clave}/${clave}`;
  return `<figure class="ancha ley-articulos" id="articulos-reformas">
${htmlCuadricula(d.vida, { nombre: d.nombre, resaltar: tocados, enlace, ancha: true, leyenda: false })}
<figcaption class="nota">
  Cada cuadro es un artículo${enlace ? " y lleva a su texto" : ""}. ${tonoMas("M")}, más veces reformado, ${d.linea ? "según las reformas de su historial." : `según las notas de reforma del
  propio texto.`}${original} ${resumenVida(d.vida, { historial: d.linea })}${tocados.size ? " Con borde, los que cambió la última reforma." : ""}
</figcaption>
</figure>`;
}

// La última reforma con su recorrido: cada cámara, la publicación y el
// registro. Los pasos del Congreso salen de la cadena de su decreto; sin ella,
// quedan la publicación y el registro.
function seccionUltimaReforma(m, d, u) {
  if (!u) return "";
  const e = (m.decretos ?? []).find((x) => x.cambio === u);
  const votos = (e?.cad?.votos ?? []).filter((v) => v.principal?.votacion.start_date);
  const pasos = votos
    .map((v) => {
      const vt = v.principal.votacion;
      const hecho = RESULTADO[vt.result] ? `${RESULTADO[vt.result]} con` : "Se vota:";
      return [vt.start_date, `<strong>${esc(nombreCamara(v.camara.nombre))}.</strong> ${hecho} ${frasesVoto(cuentasVoto(vt.counts))}.`];
    })
    .sort((a, b) => a[0].localeCompare(b[0]));
  const publicada = e?.decreto.fecha ?? fechaPublicacion(u);
  const medio = u.medio === "DOF" ? "Diario Oficial" : (u.medio ?? "Publicación");
  if (publicada) pasos.push([publicada, `<strong>${esc(medio)}.</strong> Se publica ${e ? "el decreto" : "la reforma"}.`]);
  if (u.registrado) pasos.push([u.registrado, "<strong>OpenCodice.</strong> Se registra el cambio, comparado con el documento oficial."]);
  const enlaces = [
    e?.decreto.url ? `<a href="${esc(e.decreto.url)}">Decreto en el Diario Oficial</a>` : "",
    e?.cad?.expediente?.expediente ? `<a href="${esc(urlExpediente(e.cad.expediente.expediente.id))}">Expediente legislativo</a>` : "",
    `<a href="${esc(urlCambio(u))}">La reforma completa</a>`,
  ].filter(Boolean);
  const camaras = votos
    .map((v) => {
      const vt = v.principal.votacion;
      const conVotos = conVotosDe(v.principal);
      return htmlVotacion({
        titulo: `${esc(nombreCamara(v.camara.nombre))}, ${fechaLarga(vt.start_date)}`,
        c: cuentasVoto(vt.counts),
        grupos: m.vinculos ? porGrupo(m.vinculos, vt, conVotos).grupos : [],
        enlace: urlVotacion((conVotos ?? vt).id),
        quienes: esSenado(v.camara.nombre) ? "senador" : "diputado",
      });
    })
    .join("\n");
  return `<section class="ley-reforma">
<h2 id="ultima-reforma">Última reforma</h2>
<h3><a href="${esc(urlCambio(u))}">${esc(tituloCambio(u))}</a></h3>
<p>${e ? esc(e.decreto.titulo) : `${resumenCambio(u)}.`}</p>
<p class="nota">${enlaces.join(" · ")}</p>
<div class="cronologia">
${pasos.map(([f, texto]) => `<div><time datetime="${esc(f)}">${esc(f)}</time><span>${texto}</span></div>`).join("\n")}
</div>
</section>${
    camaras
      ? `
<h2 id="votaciones">Cómo se votó</h2>
${leyendaVotos}
${camaras}`
      : ""
  }`;
}

// El primer artículo que cambió la última reforma, antes y después; los demás
// se enlazan a la página de la reforma.
function seccionCambioTexto(u) {
  if (!u) return "";
  const claves = articulosDe(u);
  const primero = claves.find((k) => {
    const t = u.textos[k];
    return t && (t.antes != null || t.despues != null);
  });
  if (!primero) return "";
  const t = u.textos[primero];
  const d = diferenciaArticulo(t.antes, t.despues);
  if (d.iguales) return "";
  const otros = claves.filter((k) => k !== primero);
  const nombrados = otros.slice(0, EN_LINEA).map((k) => `<a href="${esc(urlCambio(u))}#art-${esc(k)}">${esc(u.etiquetas[k] ?? k)}</a>`);
  const tambien = otros.length
    ? ` La reforma cambió también ${otros.length === 1 ? "el artículo" : "los artículos"} ${lista(nombrados)}${otros.length > EN_LINEA ? ` y ${numero(otros.length - EN_LINEA)} más` : ""}.`
    : "";
  return `<h2 id="texto">Qué cambió en el texto</h2>
<p class="art-cambio">${esc(encabezado(t.despues) ?? encabezado(t.antes) ?? primero)}</p>
<div class="dif">
${d.html}
</div>
<p class="nota">Los párrafos sin cambios se resumen.${d.truncado ? ` Faltan ${plural(d.truncado, "párrafo", "párrafos")} de este artículo.` : ""}${tambien}</p>
<p class="botones"><a class="boton boton-borde" href="${esc(urlCambio(u))}">Ver la reforma completa</a></p>`;
}

// La dirección fija de un artículo y la de su versión en la última reforma.
function seccionCitar(d, u) {
  if (d.retirado) return "";
  const clave = (u ? articulosDe(u)[0] : null) ?? d.vida?.articulos[0]?.clave;
  if (!clave) return "";
  return `<h2 id="citar">Para citar</h2>
<p>Cada artículo tiene una dirección fija, y cada versión un enlace permanente que no cambia aunque la ley se reforme después.</p>
<pre><code>${SITIO}/ley/${esc(d.clave)}/${esc(clave)}${u ? `\n${SITIO}/ley/${esc(d.clave)}/${esc(clave)}@${esc(u.id)}` : ""}</code></pre>`;
}

// Una fuente que es una copia del Internet Archive: la dirección oficial que
// archiva. Las demás son ya la oficial.
function origenFuente(url) {
  const m = /^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\/(https?:\/\/.+)$/.exec(url ?? "");
  return { original: m ? m[1] : url, archivada: Boolean(m) };
}

// Cuántas versiones de un documento con historia completa salen del PDF
// consolidado y cuántas se reconstruyeron.
function textoNiveles(d) {
  const n = (nivel) => d.cambios.filter((c) => c.verificacion === nivel).length;
  const partes = [
    n("extraido") ? `${numero(n("extraido"))} ${n("extraido") === 1 ? "sale" : "salen"} del PDF consolidado de la Cámara de Diputados` : "",
    n("reconstruido")
      ? `${numero(n("reconstruido"))} ${n("reconstruido") === 1 ? "se reconstruyó" : "se reconstruyeron"} aplicando cada decreto sobre una transcripción pública, cotejada contra el decreto`
      : "",
  ].filter(Boolean);
  return partes.length ? `De sus versiones, ${lista(partes)}; cada cambio dice su nivel de verificación.` : "";
}

function paginaDocumento(m, d, generada) {
  const { repo, ruta } = textoVigente(d);
  const n = (t) => d.cambios.filter((c) => c.clase === t).length;
  const resumen = [
    plural(n("reforma"), "reforma", "reformas"),
    ...(n("erratas") ? [plural(n("erratas"), "fe de erratas", "fes de erratas")] : []),
    ...(d.linea && !n("correccion") ? [] : [plural(n("correccion"), "corrección de extracción", "correcciones de extracción")]),
  ];
  if (n("metadatos")) resumen.push(plural(n("metadatos"), "cambio de metadatos", "cambios de metadatos"));
  const ajustes =
    n("ajuste") === 1
      ? " El ajuste de su lectura en los días siguientes a su alta está bajo ella."
      : n("ajuste")
        ? ` Los ${numero(n("ajuste"))} ajustes de su lectura en los días siguientes a su alta están bajo ella.`
        : "";
  const sobre = `<p class="sobre"><a href="/leyes">Leyes</a> / <a href="${BASE}/documentos">Bitácora</a>${d.sigla && d.sigla !== d.nombre ? ` · ${esc(d.sigla)}` : ""}${d.retirado ? " · retirado" : ""}</p>`;
  const enlaces = [...d.repos]
    .map((r) => {
      const ruta2 = r === repo ? ruta : textoVigente({ ...d, repos: new Set([r]) }).ruta;
      return `<a href="${esc(gh(r, `/tree/main/${ruta2}`))}">texto en ${esc(r)}</a> (<a href="${esc(gh(r, `/commits/main/${ruta2}`))}">historial</a>)`;
    })
    .join(" · ");
  const ultima = d.cambios.find((c) => c.clase === "reforma") ?? null;
  const articulos = d.vida?.conIndice ? d.vida.articulos.length : null;
  const publicada = ultima ? fechaPublicacion(ultima) : null;
  const vigente = d.retirado
    ? "Ya no se publica: su extracción dejó de reproducir fielmente el PDF oficial."
    : `Texto vigente${articulos ? `, con ${plural(articulos, "artículo", "artículos")}` : ""}.${
        ultima ? ` La última reforma registrada${publicada ? ` se publicó el ${fechaLarga(publicada)}` : ""}: ${resumenCambio(ultima).replace(/^./, (l) => l.toLowerCase())}.` : ""
      }`;
  const fuente = d.cambios.find((c) => c.fuente)?.fuente;
  const { original: fuenteOriginal, archivada } = origenFuente(fuente);
  const alta = d.cambios.at(-1);
  const desde = d.linea
    ? `Su historial empieza en su texto original, publicado el ${fechaLarga(alta.dia)}, y tiene ${lista(resumen)}. ${textoNiveles(d)}`
    : `Desde su alta el ${fechaLarga(alta.dia)} se registraron ${lista(resumen)}.`;
  const botones = d.retirado
    ? ""
    : `<p class="botones">
  <a class="boton" href="/ley/${esc(d.clave)}">Leer el texto</a>
  <a class="boton boton-borde" href="#cambios">Ver todos los cambios</a>
  <a href="/ley/${esc(d.clave)}.md">Descargar en Markdown →</a>
</p>`;
  const cuerpo = `<div class="ley-intro">
<p>${vigente}</p>
<p class="nota">
  ${fuente ? `Fuente: <a href="${esc(fuente)}">${esc(new URL(fuenteOriginal).hostname.replace(/^www\./, ""))}</a>${archivada ? ", en la copia que guarda el Internet Archive" : ""}. ` : ""}${desde}${ajustes}${
    d.versiones?.length ? ` De antes de su alta hay <a href="#versiones">${plural(d.versiones.length, "versión reconstruida", "versiones reconstruidas")}</a>, desde ${fechaLarga(d.versiones.at(-1).dia)}.` : ""
  }
  ${enlaces}
</p>
${botones}
</div>
${seccionCuadricula(d, ultima)}
${seccionUltimaReforma(m, d, ultima)}
${seccionCambioTexto(ultima)}
<h2 id="cambios">Cambios registrados</h2>
${listaCambios(
  d.cambios.filter((c) => c.clase !== "ajuste"),
  { conDocumento: false, fecha: "registro" },
)}
${seccionVersiones(d)}
${seccionDecretos(m, d)}
${seccionCronologia(m, d) || reformasAnteriores(d)}
${seccionCitar(d, ultima)}`;
  return pagina({
    url: urlDocumento(d.clave),
    tarjeta: { titulo: d.nombre, detalle: "Su texto vigente, su última reforma con cómo se votó y lo que cambió, y todos sus cambios registrados." },
    markdown: `${urlDocumento(d.clave)}index.md`,
    jsonld: d.retirado ? null : jsonldDocumento(d),
    titulo: `${d.nombre}: historia`,
    h1: d.nombre,
    descripcion: `${d.nombre} en OpenCodice: su texto vigente por artículo, su última reforma con las votaciones y la diferencia de su texto, y todos sus cambios.`,
    cuerpo,
    sobre,
    generada,
  });
}

// ------------------------------------------------------------------ cambio

// El decreto (o la fe de erratas) que el commit registra: el número que le da
// la Cámara de Diputados, su título y sus archivos.
const nombreArchivoUrl = (url) => decodeURIComponent(url.split("/").at(-1) ?? url);

function filasDecreto(c) {
  const filas = [];
  if (c.decretos.length || (c.tituloDecreto && c.linea)) {
    const numeros = c.decretos.length ? `${c.decretos.length === 1 ? "Número" : "Números"} ${lista(c.decretos.map(esc))} en la lista de la Cámara de Diputados` : "";
    filas.push([c.tipo === "erratas" ? "Decreto que corrige" : "Decreto", [c.tituloDecreto ? esc(c.tituloDecreto) : "", numeros ? `<span class="tenue">${numeros}</span>` : ""].filter(Boolean).join("<br>")]);
  }
  if (c.decretoFuentes.length) {
    filas.push([
      c.tipo === "reforma" ? "Texto del decreto" : "Texto publicado",
      c.decretoFuentes.map((u) => `<a href="${esc(u)}">${esc(nombreArchivoUrl(u))}</a>`).join("<br>"),
    ]);
  }
  if (c.decretoSha256.length) filas.push(["SHA-256 del decreto", c.decretoSha256.map((h) => `<code>${esc(h)}</code>`).join("<br>")]);
  return filas;
}

// Qué significa cada nivel de `Verificacion` y sus contadores, que cuentan
// párrafos del texto completo del documento en esa fecha.
const NIVEL_VERIFICACION = {
  extraido: ["Extraído", "el texto de ese día sale del PDF consolidado de la Cámara de Diputados"],
  reconstruido: [
    "Reconstruido",
    "no se conserva un PDF consolidado con el texto de ese día (antes de 2006 la Cámara no los publicaba); el texto se armó aplicando cada decreto sobre una transcripción pública, cotejada contra el PDF o el escaneo del decreto",
  ],
};

function contadoresVerificacion(c) {
  return [
    [c.parrafosSinCotejar, "no se pudo cotejar letra por letra", "no se pudieron cotejar letra por letra"],
    [c.parrafosCotejoOptico, "se cotejó solo por lectura óptica del escaneo", "se cotejaron solo por lectura óptica del escaneo"],
    [c.parrafosDistintos, "difiere de lo impreso en su decreto", "difieren de lo impreso en su decreto"],
  ]
    .filter(([n]) => n)
    .map(([n, uno, varios]) => `${plural(n, "párrafo", "párrafos")} ${n === 1 ? uno : varios}`);
}

function textoVerificacion(c) {
  const [nombre, explicacion] = NIVEL_VERIFICACION[c.verificacion] ?? [c.verificacion, ""];
  const cs = contadoresVerificacion(c);
  const cuenta = cs.length
    ? `Del texto completo en esa fecha, ${lista(cs)}.`
    : c.verificacion === "reconstruido" && c.parrafosSinCotejar === 0
      ? "Ningún párrafo del texto completo en esa fecha quedó sin cotejar."
      : "";
  return { nombre, explicacion, cuenta };
}

function htmlVerificacion(c) {
  const v = textoVerificacion(c);
  return `${esc(v.nombre)}${v.explicacion ? ` <span class="tenue">· ${esc(v.explicacion)}</span>` : ""}${v.cuenta ? `<br>${esc(v.cuenta)}` : ""}`;
}

// «ceyusa/cpeum-decretos@a369bbf86a82» → el repositorio en ese commit.
function urlTranscripcion(t) {
  const [repo, ver] = t.split("@");
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}${ver ? `/tree/${ver}` : ""}` : null;
}

function htmlTranscripcion(t) {
  const url = urlTranscripcion(t);
  return url ? `<a href="${esc(url)}"><code>${esc(t)}</code></a>` : `<code>${esc(t)}</code>`;
}

function fichaCambio(c) {
  const filas = [];
  const nota = {
    correccion: "la ley no cambió: se leyó mejor el mismo PDF",
    metadatos: "solo cambió la metadata del documento, no el texto de sus artículos",
    ajuste: "ajuste inicial: se afinó la lectura del PDF en los días siguientes a su alta",
  }[c.clase];
  if (c.tipo === "version") return fichaVersion(c);
  const notaTipo = c.original
    ? "el documento como se publicó; de aquí parte su historial"
    : c.tipo === "erratas"
      ? `corrección publicada en ${c.medio === "DOF" ? "el Diario Oficial" : "el periódico oficial"} al texto de una publicación anterior`
      : nota;
  filas.push(["Tipo", `${esc(c.original || c.tipo === "erratas" ? nombreClase(c) : NOMBRE_TIPO[c.tipo])}${notaTipo ? ` <span class="tenue">· ${notaTipo}</span>` : ""}`]);
  if (c.alta) filas.push(["Ajuste de", `<a href="${esc(urlCambio(c.alta))}">${esc(tituloCambio(c.alta))}</a>`]);
  if (c.ajustes?.length) filas.push(["Ajustes iniciales", `<a href="#ajustes">${plural(c.ajustes.length, "commit", "commits")}</a>`]);
  if (c.publicaciones.length) {
    const origen =
      c.origen === "notas"
        ? "fechas nuevas en las notas de reforma del texto"
        : c.origen === "portada"
          ? "fecha de la versión en la portada del PDF"
          : "";
    filas.push([
      c.tipo === "alta" && !c.original ? "Versión" : c.publicaciones.length > 1 ? "Publicaciones" : "Publicación",
      `${c.medio ? `${esc(c.medio)}: ` : ""}${lista(c.publicaciones.map((f) => `<span class="fecha">${fechaLarga(f)}</span>`))}${
        origen ? ` <span class="tenue">(${origen})</span>` : ""
      }`,
    ]);
  } else if (c.medio) filas.push(["Medio", esc(c.medio)]);
  if (c.registrado) filas.push(["Registrado", momento(c.fecha)]);
  filas.push(...filasDecreto(c));
  if (c.verificacion) filas.push(["Verificación", htmlVerificacion(c)]);
  if (c.fuente) filas.push([origenFuente(c.fuente).archivada ? "Copia archivada del PDF" : "Fuente oficial", `<a href="${esc(c.fuente)}">${esc(c.fuente)}</a>`]);
  if (c.sha256) filas.push(["SHA-256 de la fuente", `<code>${esc(c.sha256)}</code>`]);
  if (c.extractor) {
    const [repoExt, ver] = c.extractor.split("@");
    filas.push(["Extractor", `<a href="${esc(`https://github.com/${repoExt}/tree/${ver}`)}"><code>${esc(c.extractor)}</code></a>`]);
  }
  if (c.transcripcion) filas.push(["Transcripción", htmlTranscripcion(c.transcripcion)]);
  if (c.transitorios.length || c.transitoriosSinLeer.length) {
    filas.push(["Transitorios", `<a href="#transitorios">${plural(c.transitorios.length + c.transitoriosSinLeer.length, "archivo", "archivos")}</a>`]);
  }
  filas.push(["Commit", `<a href="${esc(urlCommit(c))}"><code>${esc(c.repo)}@${esc(c.sha.slice(0, 9))}</code></a>`]);
  if (c.separacion === "no-disponible") {
    filas.push(["Nota", "No se conocía el extractor de la versión anterior, así que este cambio puede incluir también correcciones de extracción."]);
  }
  for (const o of c.otros) {
    filas.push(["También en", `<a href="${esc(urlCambio(o))}">${esc(o.repo)}</a> (<a href="${esc(urlCommit(o))}">commit</a>)`]);
  }
  return `<dl class="ficha">\n${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("\n")}\n</dl>`;
}

// La ficha de una versión del histórico: de dónde salió y con qué se leyó.
// El commit se enlaza, pero no es referencia: el tag se puede regenerar.
function fichaVersion(c) {
  const filas = [
    ["Tipo", 'Versión anterior <span class="tenue">· texto reconstruido de una copia archivada del PDF oficial</span>'],
    ["Publicación", `${c.medio ? `${esc(c.medio)}: ` : ""}<span class="fecha">${fechaLarga(fechaPublicacion(c))}</span> <span class="tenue">(${
      c.origen === "notas" ? "la fecha más reciente en las notas de reforma de esa copia" : "fecha de la versión en la portada del PDF"
    })</span>`],
  ];
  if (c.fuente) filas.push(["Copia archivada", `<a href="${esc(c.fuente)}">${esc(c.fuente)}</a>`]);
  if (c.sha256) filas.push(["SHA-256 de la copia", `<code>${esc(c.sha256)}</code>`]);
  if (c.extractor) {
    const [repoExt, ver] = c.extractor.split("@");
    filas.push(["Extractor", `<a href="${esc(`https://github.com/${repoExt}/tree/${ver}`)}"><code>${esc(c.extractor)}</code></a>`]);
  }
  filas.push([
    "En git",
    `<a href="${esc(gh(c.repo, `/commits/${c.tag}`))}">tag <code>${esc(c.tag)}</code></a>, <a href="${esc(urlCommit(c))}">commit <code>${esc(c.sha.slice(0, 9))}</code></a> <span class="tenue">(el tag se puede regenerar: la referencia es el documento y su fecha de publicación)</span>`,
  ]);
  return `<dl class="ficha">\n${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("\n")}\n</dl>`;
}

const ESTADO_ARTICULO = [
  ["adicionados", "Adicionado", "Adicionados"],
  ["modificados", "Modificado", "Modificados"],
  ["derogados", "Derogado", "Derogados"],
  ["corregidos", "Corregido", "Corregidos"],
  ["retirados", "Retirado", "Retirados"],
];

const ESTADO_ARCHIVO = { A: "agregado", M: "modificado", D: "borrado" };

function seccionArticulos(c) {
  const claves = articulosDe(c);
  if (c.tipo === "version" && (c.primera || !claves.length)) {
    return `<h2 id="articulos">Artículos</h2>
<p>
  ${resumenCambio(c)}. Su texto completo en esta versión está en
  <a href="${esc(gh(c.repo, `/tree/${c.sha}/${c.documento}`))}">GitHub</a>.
</p>`;
  }
  const rama = c.tipo === "version" ? c.tag : "main";
  if (c.tipo === "alta" || c.tipo === "retiro") {
    const { ruta } = textoVigente({ ...c.doc, repos: new Set([c.repo]) });
    const rev = c.tipo === "retiro" ? `${c.sha}^` : c.sha;
    return `<h2 id="articulos">Artículos</h2>
<p>
  ${resumenCambio(c)}. ${c.tipo === "alta" ? "Su texto completo en esta versión" : "Su último texto publicado"} está en
  <a href="${esc(gh(c.repo, `/tree/${rev}/${ruta}`))}">GitHub</a>.
</p>`;
  }
  if (!claves.length) {
    const as = c.archivosMetadata;
    return `<h2 id="articulos">Artículos</h2>
<p>Ningún artículo cambió: solo la metadata del documento (índice, segmentos o notas de reforma).</p>${
      as.length
        ? `
<h3>Archivos de metadata</h3>
<ul class="archivos">
${as.map((a) => `<li><a href="${esc(gh(c.repo, `/blob/${a.estado === "D" ? `${c.sha}^` : c.sha}/${a.ruta}`))}"><code>${esc(a.ruta)}</code></a> <span class="tenue">${ESTADO_ARCHIVO[a.estado] ?? esc(a.estado)}</span></li>`).join("\n")}
</ul>`
        : ""
    }`;
  }
  const grupos = ESTADO_ARTICULO.filter(([k]) => c[k].length)
    .map(
      ([k, , plural]) => `<h3>${plural} (${numero(c[k].length)})</h3>
<ul class="articulos">${c[k].map((a) => `<li><a href="#art-${esc(a)}">${esc(c.etiquetas[a] ?? a)}</a></li>`).join("")}</ul>`,
    )
    .join("\n");
  const estado = Object.fromEntries(ESTADO_ARTICULO.flatMap(([k, uno]) => c[k].map((a) => [a, uno])));
  const mostrados = claves.slice(0, DIFERENCIAS_MAX);
  const difs = mostrados
    .map((k) => {
      const t = c.textos[k] ?? {};
      const d = diferenciaArticulo(t.antes, t.despues);
      const enlaces = [
        t.antes != null ? `<a href="${esc(gh(c.repo, `/blob/${c.sha}^/${t.ruta}`))}">antes</a>` : "",
        t.despues != null ? `<a href="${esc(gh(c.repo, `/blob/${c.sha}/${t.ruta}`))}">después</a>` : "",
        t.ruta ? `<a href="${esc(gh(c.repo, `/commits/${rama}/${t.ruta}`))}">historial</a>` : "",
      ].filter(Boolean);
      const cuerpo =
        t.antes == null && t.despues == null
          ? '<p class="tenue">El archivo del artículo no está ni antes ni después de este commit.</p>'
          : d.iguales
            ? '<p class="tenue">Su texto no cambió en este commit.</p>'
            : `<div class="dif">\n${d.html}\n${
                d.truncado
                  ? `<p class="omitidos">${plural(d.truncado, "párrafo más", "párrafos más")}: la diferencia completa está en <a href="${esc(urlCommit(c))}">el commit</a>.</p>`
                  : ""
              }</div>`;
      return `<section class="articulo" id="art-${esc(k)}">
<h3>${esc(encabezado(t.despues) ?? encabezado(t.antes) ?? k)} <span class="tipo">${esc(estado[k])}</span> <span class="enlaces">${enlaces.join(" · ")}</span></h3>
${cuerpo}
</section>`;
    })
    .join("\n");
  const resto = claves.length - mostrados.length;
  return `<h2 id="articulos">Artículos</h2>
${grupos}
<h2 id="texto">El texto, antes y después</h2>
<p class="leyenda"><span><del class="muestra">tachado</del> texto quitado</span> <span><ins class="muestra">subrayado</ins> texto nuevo</span> <span>los párrafos sin cambios se resumen</span></p>
${difs}
${resto > 0 ? `<p class="aviso">Faltan ${plural(resto, "artículo", "artículos")} más; su diferencia está en <a href="${esc(urlCommit(c))}">el commit</a>.</p>` : ""}`;
}

// Un archivo de Markdown como párrafos, con sus encabezados en negritas.
const htmlParrafos = (texto) =>
  texto
    .trim()
    .split(/\n\s*\n/)
    .map((p) => (/^#{1,6} /.test(p) ? `<p class="enc">${esc(p.replace(/^#{1,6} /, ""))}</p>` : `<p>${esc(p)}</p>`))
    .join("\n");

// Los transitorios del decreto: los archivos `transitorios/NNN.md` que el
// commit agrega o cambia (una reforma puede tocar los de un decreto anterior).
function seccionTransitorios(c) {
  if (!c.transitorios.length && !c.transitoriosSinLeer.length) return "";
  const bloques = c.transitorios
    .map((k) => {
      const t = c.textosTransitorios?.[k] ?? {};
      if (!t.ruta) return "";
      const nuevo = t.antes == null;
      const enlaces = [
        !nuevo ? `<a href="${esc(gh(c.repo, `/blob/${c.sha}^/${t.ruta}`))}">antes</a>` : "",
        t.despues != null ? `<a href="${esc(gh(c.repo, `/blob/${c.sha}/${t.ruta}`))}">${nuevo ? "archivo" : "después"}</a>` : "",
        `<a href="${esc(gh(c.repo, `/commits/main/${t.ruta}`))}">historial</a>`,
      ].filter(Boolean);
      const d = nuevo ? null : diferenciaArticulo(t.antes, t.despues);
      const cuerpo =
        t.despues == null
          ? '<p class="tenue">El archivo no está en este commit.</p>'
          : nuevo
            ? `<details class="anteriores"><summary>Ver su texto</summary>\n<div class="dif">\n${htmlParrafos(t.despues)}\n</div></details>`
            : d.iguales
              ? '<p class="tenue">Su texto no cambió en este commit.</p>'
              : `<div class="dif">\n${d.html}\n</div>`;
      return `<section class="articulo" id="tr-${esc(k)}">
<h3><code>${esc(t.ruta)}</code> <span class="tipo">${nuevo ? "Agregado" : "Modificado"}</span> <span class="enlaces">${enlaces.join(" · ")}</span></h3>
${cuerpo}
</section>`;
    })
    .join("\n");
  const sinLeer = c.transitoriosSinLeer.length
    ? `<p class="tenue">${c.transitoriosSinLeer.length === 1 ? "Falta leer del decreto el archivo" : "Faltan por leer del decreto los archivos"} ${lista(c.transitoriosSinLeer.map((k) => `<code>${esc(k)}</code>`))}.</p>`
    : "";
  return `\n<h2 id="transitorios">Transitorios</h2>
<p>Los artículos transitorios que trae ${c.original ? "el texto original" : "este decreto"}, y los de decretos anteriores que cambia, van en archivos aparte del articulado.</p>
${bloques}
${sinLeer}`;
}

function vecinos(c) {
  // Tras la versión anterior más reciente sigue el alta del documento.
  const cs = c.tipo === "version" ? [c.doc.cambios.at(-1), ...c.doc.versiones] : c.doc.cambios;
  const i = cs.indexOf(c);
  const anterior = cs[i + 1];
  const siguiente = cs[i - 1];
  const enlace = (x, flecha) =>
    x ? `<a href="${esc(urlCambio(x))}">${flecha === "←" ? "← " : ""}${esc(nombreClase(x))}, ${fechaLarga(x.dia)}${flecha === "→" ? " →" : ""}</a>` : "<span></span>";
  return `<nav class="vecinos" aria-label="Cambios vecinos del documento">${enlace(anterior, "←")}${enlace(siguiente, "→")}</nav>`;
}

// ---------------------------------------------- proceso legislativo

const NOMBRE_FUENTE_VOTACION = { senado: "el sitio del Senado", gaceta: "la Gaceta Parlamentaria", sil: "el SIL" };
const fuenteVotacion = (id) => NOMBRE_FUENTE_VOTACION[id.split("-")[0]] ?? "otra fuente";
const RESULTADO = { pass: "Aprobada", fail: "Rechazada" };
const AUTORES_MAX = 8;
// «OpenCodice/congreso-extractor:resoluciones/decretos/…» → el archivo en GitHub.
const urlResolucion = (r) => {
  const [repo, ruta] = r.split(":");
  return ruta ? `https://github.com/${repo}/blob/main/${ruta}` : null;
};
const mayuscula = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// El SIL repite los conteos al final del texto de la votación; ya van en sus columnas.
const queSeVoto = (v) => {
  const t = (v.motion?.text ?? "").replace(/\s*A favor:.*$/is, "").trim();
  return t || v.motion?.denominacion || "Votación";
};

function textoDiscrepancia(d) {
  const partes = [];
  if (d.counts_sil) partes.push("en los conteos");
  if (d.votantes_distintos?.length) partes.push(`en el voto de ${plural(d.votantes_distintos.length, "legislador", "legisladores")}`);
  const solo = (d.no_listados_en_sil ?? d.votantes_ausentes_en_sil ?? []).length;
  if (solo) partes.push(`en ${plural(solo, "legislador que el SIL no lista", "legisladores que el SIL no lista")}`);
  return partes.length ? lista(partes) : "en algún dato";
}

function notasVotacion(v, otras) {
  const notas = [];
  for (const o of otras) {
    const difiere = o.discrepancias?.length ? `; las dos fuentes difieren ${lista(o.discrepancias.map(textoDiscrepancia))}` : "";
    notas.push(`También en <a href="${esc(urlVotacion(o.id))}">${fuenteVotacion(o.id)}</a>${difiere}.`);
  }
  if (!v.votos_publicados && !otras.some((o) => o.votos_publicados)) notas.push("La fuente no publica el voto de cada legislador.");
  for (const x of [v, ...otras].filter((x) => x.inconsistencias?.length)) {
    notas.push(`Lo que publica ${fuenteVotacion(x.id)} no cuadra consigo mismo; los detalles están en <a href="${esc(urlVotacion(x.id))}">la votación</a>.`);
  }
  return notas.length ? `<br><span class="tenue">${notas.join(" ")}</span>` : "";
}

// Un hemiciclo pequeño por votación con el voto de cada quien (de la fuente
// que lo publique), enlazado a su página. Sin JavaScript.
function minisVotaciones(m, grupo) {
  const minis = grupo.votaciones
    .map(({ votacion: v, otras }) => {
      const conVotos = [v, ...otras].find((x) => x.votos_publicados && x.votes?.length);
      if (!conVotos) return "";
      const xs = asientosVotacion(m, conVotos);
      const resumen = resumenSentidos(xs);
      const fecha = v.start_date ? fechaLarga(v.start_date) : "sin fecha";
      return `<figure class="mini"><a href="${esc(urlVotacion(conVotos.id))}">${svgMini(xs, {
        modo: "votacion",
        etiqueta: `Hemiciclo de la votación del ${fecha}: ${resumen}.`,
      })}<span class="mini-t">${esc(fecha)}${RESULTADO[v.result] ? ` · ${esc(RESULTADO[v.result])}` : ""}</span></a>
<span>${resumen}</span></figure>`;
    })
    .filter(Boolean);
  return minis.length ? `<div class="minis">\n${minis.join("\n")}\n</div>` : "";
}

function tablaVotaciones(grupo, id) {
  const conteo = (v, opcion) => numero(v.counts?.find((x) => x.option === opcion)?.value);
  return tabla({
    id,
    titulo: grupo.nombre ?? "Votaciones",
    columnas: [
      { titulo: "Fecha" },
      { titulo: "Qué se votó" },
      { titulo: "Resultado" },
      { titulo: "A favor", num: true },
      { titulo: "En contra", num: true },
      { titulo: "Abstenciones", num: true },
      { titulo: "Ausentes", num: true },
    ],
    filas: grupo.votaciones.map(({ votacion: v, otras }) => [
      v.start_date ? `<span class="fecha">${fechaLarga(v.start_date)}</span>` : "—",
      `<a href="${esc(urlVotacion(v.id))}">${esc(queSeVoto(v))}</a>${notasVotacion(v, otras)}`,
      RESULTADO[v.result] ?? "—",
      conteo(v, "yes"),
      conteo(v, "no"),
      conteo(v, "abstain"),
      conteo(v, "absent"),
    ]),
  });
}

function textoAutor(a) {
  if (a.tipo === "legislador") return `<a href="${esc(urlLegislador(a.person_id))}">${esc(a.nombre)}</a>${a.partido ? ` (${esc(a.partido)})` : ""}`;
  // «del PAN», «de Morena».
  if (a.tipo === "grupo_parlamentario") return `el grupo parlamentario ${/^[A-Z]+$/.test(a.nombre) ? "del" : "de"} ${esc(a.nombre)}`;
  if (a.tipo === "ejecutivo_federal") return "el Ejecutivo Federal";
  return esc(a.nombre);
}

function listaIniciativas(xs) {
  return `<ul class="iniciativas">
${xs
  .map((a) => {
    let autores;
    if (!a.autores) autores = "su autor no está registrado";
    else if (!a.autores.length) autores = "sin autor registrado";
    else {
      const nombres = a.autores.slice(0, AUTORES_MAX).map(textoAutor);
      const resto = a.autores.length - nombres.length;
      autores = `por ${lista(resto > 0 ? [...nombres, plural(resto, "autor más", "autores más")] : nombres)}`;
    }
    const fecha = a.fecha ? `presentada el <span class="fecha">${fechaLarga(a.fecha)}</span>, ` : "";
    const texto = a.pdf ? ` · <a href="${esc(a.pdf)}">texto</a>` : "";
    return `<li>${esc(a.denominacion)} <span class="tenue">— ${fecha}${autores}${texto}</span></li>`;
  })
  .join("\n")}
</ul>`;
}

function textoExpediente(x) {
  const e = x.expediente;
  const nombre = e
    ? `<a href="${esc(urlExpediente(e.id))}">${esc(e.denominacion)}</a> · <a href="${esc(urlSilExpediente(e))}">ficha en el SIL</a>`
    : `<code>${esc(x.enlace.id)}</code>`;
  const camaras = e?.camara_origen
    ? `<br><span class="tenue">Cámara de origen: ${esc(e.camara_origen)}${e.camara_revisora ? `; revisora: ${esc(e.camara_revisora)}` : ""}.</span>`
    : "";
  if (!x.enlace.resolucion) return `${nombre}${camaras}`;
  const registro = urlResolucion(x.enlace.resolucion);
  const citas = (x.enlace.evidencia ?? [])
    .map((c) => `<li>${c.fuente === "dof" ? "Del decreto" : "Del expediente"}: «${esc(c.texto)}»</li>`)
    .join("");
  return `${nombre}${camaras}
<br><span class="tenue">Este enlace no lo hizo el programa: lo propuso un agente con citas textuales del decreto y del expediente, un programa comprobó que cada cita esté en su fuente y otro agente lo confirmó.</span>
<details class="evidencia"><summary>Evidencia</summary><ul>${citas}</ul>${registro ? `<p><a href="${esc(registro)}">Registro de la resolución</a></p>` : ""}</details>`;
}

function textoCandidatos(p) {
  if (!p.candidatos.length) return "No se identificó su expediente en el SIL.";
  const xs = p.candidatos.map((c) => {
    const nombre = c.expediente ? `<a href="${esc(urlExpediente(c.id))}">${esc(c.expediente.denominacion)}</a>` : `<code>${esc(c.id)}</code>`;
    return `<li>${nombre}${c.parecido != null ? ` <span class="tenue">(parecido del título: ${numero(Math.round(c.parecido * 100))} %)</span>` : ""}</li>`;
  });
  return `No se pudo saber con certeza cuál expediente del SIL le corresponde; ${p.candidatos.length === 1 ? "el posible es" : "los posibles son"}:
<ul>${xs.join("")}</ul>`;
}

function textoLegislaturas(l) {
  const nombres = (l.aprobaron ?? []).map((k) => esc(NOMBRES_ESTADOS[k] ?? k));
  const n = l.votos_aprobatorios ?? nombres.length;
  const fecha = l.fecha ? `, según la declaratoria del <span class="fecha">${fechaLarga(l.fecha)}</span>` : "";
  const contra = (l.no_aprobaron ?? []).map((k) => esc(NOMBRES_ESTADOS[k] ?? k));
  return `Lo aprobaron ${plural(n, "congreso local", "congresos locales")}${fecha}${nombres.length ? `: ${lista(nombres)}` : ""}.${
    contra.length ? ` En contra, según el SIL: ${lista(contra)}.` : ""
  }${
    l.nota ? ` <span class="tenue">${esc(mayuscula(l.nota))}.</span>` : ""
  }`;
}

function bloqueProceso(p, h, m, { resumido = false } = {}) {
  const d = p.decreto;
  const filas = [
    ["Decreto", d.url ? `<a href="${esc(d.url)}">${esc(d.titulo)}</a>` : esc(d.titulo)],
    ["Publicado", `DOF, <span class="fecha">${fechaLarga(d.fecha)}</span>`],
  ];
  if (p.mismoDia) {
    filas.push([
      "Nota",
      `Ese día el DOF publicó ${plural(p.mismoDia.length, "decreto", "decretos")} sobre este documento y este cambio los trae juntos: no se sabe qué artículos vienen de cada uno.`,
    ]);
  }
  if (p.expedientes.length) {
    for (const x of p.expedientes) filas.push(["Expediente", textoExpediente(x)]);
  } else filas.push(["Expediente", textoCandidatos(p)]);
  if (p.legislaturas) filas.push(["Congresos locales", textoLegislaturas(p.legislaturas)]);
  const partes = [`<dl class="ficha">\n${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("\n")}\n</dl>`];
  for (const x of p.expedientes) {
    const sufijo = p.expedientes.length > 1 ? ` del expediente ${esc(x.enlace.id)}` : "";
    if (x.iniciativas.length && !resumido) partes.push(`<${h}>Iniciativas${sufijo}</${h}>\n${listaIniciativas(x.iniciativas)}`);
    if (x.votaciones.length || x.economicas.length) {
      partes.push(`<${h}>Votaciones${sufijo}</${h}>`);
      x.votaciones.forEach((g, i) => partes.push(tablaVotaciones(g, `vot-${d.id}-${x.enlace.id}-${i}`), resumido ? "" : minisVotaciones(m, g)));
      if (!x.votaciones.length) partes.push('<p class="tenue">No hubo votaciones nominales registradas.</p>');
      if (x.economicas.length) {
        const cuentas = x.economicas.map((e) => `${plural(e.n, "votación económica", "votaciones económicas")}${e.nombre ? ` en ${esc(e.nombre)}` : ""}`);
        partes.push(`<p class="tenue">Además hubo ${lista(cuentas)}: se votan sin registro nominal, así que no queda constancia de quién votó ni en qué sentido.</p>`);
      }
    }
  }
  return partes.join("\n");
}

// La cadena de cada decreto (arriba de la página) y, debajo, quién la
// propuso, cómo votó cada cámara, los congresos locales y el detalle del
// proceso legislativo. Sin decretos, nada.
function seccionVinculos(c, fuente) {
  const ps = vinculosDe(fuente, c);
  if (!ps.length) return { cadena: "", html: "" };
  const varios = ps.length > 1;
  const cads = ps.map((p) => cadenaDe(fuente, p, c, { articulos: textoArticulos(c, articulosDe(c)) }));
  const sufijo = (i) => (varios ? `-${i + 1}` : "");
  const deDecreto = (i) => (varios ? ` <span class="tenue">· decreto ${i + 1} de ${ps.length}</span>` : "");

  const cadena = `<h2 id="cadena">La cadena de la reforma</h2>
<p class="tenue">Cada paso con su fecha y los días desde el anterior. Un paso sin dato queda vacío, con su motivo.</p>
${cads
  .map(
    (cad, i) =>
      `${varios ? `<h3>Decreto ${i + 1} de ${ps.length}</h3>\n` : ""}<div class="ancho">\n${htmlCadena(cad, sufijo(i))}\n</div>`,
  )
  .join("\n")}`;

  const secciones = cads.flatMap((cad, i) => {
    const xs = [];
    const quien = htmlQuien(cad);
    if (quien) xs.push(`<h2 id="iniciativas${sufijo(i)}">Quién la propuso${deDecreto(i)}</h2>\n${quien}`);
    const votos = htmlVotos(fuente, cad, sufijo(i));
    if (votos) xs.push(`<h2 id="votos${sufijo(i)}">Cómo votaron${deDecreto(i)}</h2>\n${votos}`);
    const estados = htmlCongresos(cad);
    if (estados) xs.push(`<h2 id="estados${sufijo(i)}">Los congresos locales${deDecreto(i)}</h2>\n${estados}`);
    return xs;
  });

  // Lo que ya está arriba (iniciativas y hemiciclos de un expediente que ligó
  // el programa) no se repite en el detalle.
  const bloques = ps.map((p, i) => {
    const opciones = { resumido: Boolean(cads[i].expediente) };
    return varios
      ? `<h3>Decreto ${i + 1} de ${ps.length}</h3>\n<section class="proceso">\n${bloqueProceso(p, "h4", fuente, opciones)}\n</section>`
      : bloqueProceso(p, "h3", fuente, opciones);
  });
  const html = `${secciones.join("\n")}
<h2 id="proceso">Proceso legislativo</h2>
<p class="tenue">Del Diario Oficial de la Federación y del Sistema de Información Legislativa (SIL) de Gobernación, según <a href="https://github.com/${ORG}/congreso-mexicano">${ORG}/congreso-mexicano</a>.</p>
${bloques.join("\n")}`;
  return { cadena, html };
}

const textoVida = (vida, linea = false) =>
  linea
    ? "<p>Cada punto es una fecha de reforma de su historial.</p>"
    : `<p>Cada punto es una reforma que anota el texto vigente en sus notas de reforma${vida.omitidas ? ", sin la publicación original de 1917" : ""}.</p>`;

// Los artículos que no caben en la línea de vida: se nombran si son pocos.
const NOMBRAR_RESTO = 20;
function restoVida(vida, claves, documento, etiquetas = {}) {
  const resto = claves.slice(FILAS_VIDA);
  if (!resto.length) return "";
  if (resto.length <= NOMBRAR_RESTO) {
    const nombres = resto.map((k) => vida.articulos.find((a) => a.clave === k)?.etiqueta ?? etiquetas[k] ?? k);
    return `<p class="tenue">Y ${plural(resto.length, "artículo más", "artículos más")}: ${esc(lista(nombres))}.</p>`;
  }
  return `<p class="tenue">Se muestran ${numero(FILAS_VIDA)} de ${plural(claves.length, "artículo", "artículos")}; la historia de cada uno está en <a href="${esc(urlDocumento(documento))}">la página del documento</a>.</p>`;
}

// La línea de vida de los artículos que tocó una reforma, con ella resaltada.
function seccionVida(c) {
  const d = c.doc.vida;
  if (!d || c.tipo !== "reforma") return "";
  const claves = [...c.adicionados, ...c.modificados, ...c.derogados];
  const svg = htmlLineaVida(d, claves, c.publicaciones, { etiquetas: c.etiquetas, sigla: c.doc.sigla });
  if (!svg) return "";
  return `<h2 id="vida">La vida de estos artículos</h2>
${textoVida(d, c.doc.linea)}
${svg}
${restoVida(d, claves, c.documento, c.etiquetas)}
<h3 class="grupo-vida">Dónde están en ${esc(c.doc.sigla ?? c.doc.nombre)}</h3>
<p>Cada cuadro es un artículo del texto vigente; más oscuro, más reformas. Con borde, los de esta reforma.</p>
${htmlCuadricula(d, { nombre: c.doc.nombre, resaltar: new Set(claves) })}
<p class="tenue">${resumenVida(d, { historial: c.doc.linea })}</p>`;
}

function tituloCambio(c) {
  const f = fechaPublicacion(c);
  if (c.tipo === "version") return `Versión del ${fechaLarga(f)}`;
  if (c.tipo === "reforma") return f ? `Reforma del ${fechaLarga(f)}` : `Reforma registrada el ${fechaLarga(c.dia)}`;
  if (c.tipo === "erratas") return `${nombreClase(c)} del ${fechaLarga(c.dia)}`;
  if (c.original) return c.nombrePropio ?? `Texto original del ${fechaLarga(c.dia)}`;
  if (c.clase === "ajuste") return `Ajuste inicial del ${fechaLarga(c.dia)}`;
  if (c.clase === "metadatos") return `Cambio de metadatos del ${fechaLarga(c.dia)}`;
  if (c.tipo === "correccion") return `Corrección de extracción del ${fechaLarga(c.dia)}`;
  if (c.tipo === "alta") return `Alta del ${fechaLarga(c.dia)}`;
  return `Retiro del ${fechaLarga(c.dia)}`;
}

function seccionAjustes(c) {
  if (!c.ajustes?.length) return "";
  return `<h2 id="ajustes">Ajustes iniciales</h2>
<p>
  En los días siguientes a su alta, y antes de su primera reforma, se afinó la lectura del PDF
  en ${plural(c.ajustes.length, "commit", "commits")}. La ley no cambió, y no se cuentan como correcciones de extracción.
</p>
${listaCambios(c.ajustes, { conDocumento: false })}`;
}

function paginaCambio(c, generada, vinculos) {
  const sobre = `<p class="sobre"><a href="${esc(urlDocumento(c.documento))}">${esc(c.doc.nombre)}</a></p>`;
  const proceso = seccionVinculos(c, vinculos);
  const cuerpo = `<p>${resumenCambio(c)}.</p>
${proceso.cadena}
${proceso.html}
${proceso.cadena ? '<h2 id="registro">El registro</h2>\n' : ""}${fichaCambio(c)}
${seccionArticulos(c)}${seccionTransitorios(c)}
${seccionVida(c)}
${seccionAjustes(c)}
<h2>En la historia del documento</h2>
${vecinos(c)}`;
  const h1 = tituloCambio(c);
  const resumen = `${resumenCambio(c).replace(/<[^>]+>/g, "")}.`;
  return pagina({
    url: urlCambio(c),
    tipo: "article",
    markdown: `${urlCambio(c)}.md`,
    tarjeta: { etiqueta: c.doc.nombre, detalle: resumen },
    titulo: `${h1} · ${c.doc.sigla ?? c.doc.nombre}`,
    h1,
    descripcion: `${nombreClase(c)} de ${c.doc.nombre}: ${resumen}`,
    cuerpo,
    sobre,
    generada,
  });
}

const AVISO_VERSION = `<p class="aviso">
  Esta versión es anterior al alta del documento en OpenCodice. Su texto se reconstruyó de una
  copia del PDF de la Cámara de Diputados que guardó el Internet Archive, con el mismo extractor
  que el texto vigente; no pasó por la verificación de cada reforma nueva. Las diferencias son
  contra la versión anterior que se conserva, que puede no ser la reforma inmediata anterior.
</p>`;

function paginaVersion(c, generada) {
  const sobre = `<p class="sobre"><a href="${esc(urlDocumento(c.documento))}">${esc(c.doc.nombre)}</a> · <a href="${esc(urlDocumento(c.documento))}#versiones">versiones anteriores</a></p>`;
  const cuerpo = `<p>${resumenCambio(c)}.</p>
${AVISO_VERSION}
${fichaCambio(c)}
${seccionArticulos(c)}
<h2>En la historia del documento</h2>
${vecinos(c)}`;
  const h1 = tituloCambio(c);
  const resumen = `${resumenCambio(c).replace(/<[^>]+>/g, "")}.`;
  return pagina({
    url: urlCambio(c),
    tipo: "article",
    markdown: `${urlCambio(c)}.md`,
    // Una sola tarjeta por documento para todas sus versiones: son miles de
    // páginas y cada tarjeta distinta es un archivo más del despliegue.
    tarjeta: { etiqueta: c.doc.nombre, titulo: "Versiones anteriores", detalle: "El texto de la ley en cada versión que se conserva, con lo que cambió de una a otra." },
    titulo: `${h1} · ${c.doc.sigla ?? c.doc.nombre}`,
    h1,
    descripcion: `Versión anterior de ${c.doc.nombre}, publicada el ${fechaLarga(fechaPublicacion(c))}: ${resumen}`,
    cuerpo,
    sobre,
    generada,
  });
}

// Las versiones anteriores al alta, en la página del documento.
function seccionVersiones(d) {
  if (!d.versiones.length) return "";
  const filas = d.versiones
    .map(
      (c) => `<li class="cambio">
<p class="c-titulo">${etiquetaTipo(c)} <a href="${esc(urlCambio(c))}">${medioYFecha(c)}</a></p>
<p class="c-datos">${resumenCambio(c)}</p>
</li>`,
    )
    .join("\n");
  return `<h2 id="versiones">Versiones anteriores a su alta</h2>
<p>
  ${plural(d.versiones.length, "versión", "versiones")} del texto, de ${fechaLarga(d.versiones.at(-1).dia)} a ${fechaLarga(d.versiones[0].dia)},
  reconstruidas de las copias del PDF oficial que guardó el Internet Archive
  (<a href="${esc(gh(REPO_VERSIONES, `/commits/${d.versiones[0].tag}`))}">tags <code>${esc(d.clave)}/…</code> de ${REPO_VERSIONES}</a>). Solo están
  las versiones de las que se conserva una copia: entre dos de ellas puede haber más de una reforma.
</p>
<ul class="cambios">
${filas}
</ul>`;
}

// ------------------------------------------------------------------ decretos

// Los decretos de congreso-mexicano con lo que el registro sabe de cada uno:
// el commit de reforma que lo registra (si lo hay; si no, su propia página) y
// su cadena, de la que salen los conteos de las listas.
function registroDecretos(m, vinculos) {
  if (!vinculos?.ok) return [];
  const conCommit = new Map();
  const reformas = m.cambios.filter((c) => c.tipo === "reforma").sort((a, b) => Number(b.principal) - Number(a.principal));
  for (const c of reformas) for (const p of vinculosDe(vinculos, c)) if (!conCommit.has(p.decreto.id)) conCommit.set(p.decreto.id, c);
  const es = decretosDelRegistro(vinculos.decretos, m.documentos, conCommit);
  for (const e of es) {
    e.url = e.cambio ? urlCambio(e.cambio) : urlDecreto(e.decreto);
    const x = e.primario;
    const cambio = { documento: x.clave, publicaciones: [x.publicacion], tipo: "reforma", sha: null, dia: null };
    e.proceso = vinculosDe(vinculos, cambio).find((p) => p.decreto.id === e.decreto.id) ?? null;
    e.cad = e.proceso ? cadenaDe(vinculos, e.proceso, cambio, { registro: textoRegistro(e.docs) }) : null;
  }
  return es;
}

const nombreCorto = (x) => x.doc?.sigla ?? x.doc?.nombre ?? x.clave;

// Lo que dice el último paso de la cadena de un decreto sin commit, de cada
// documento que toca, agrupados por cómo quedan frente al registro.
function textoRegistro(docs) {
  const alta = (x) => (x.alta ? `<a href="${esc(urlCambio(x.alta))}">${esc(nombreCorto(x))}</a>` : esc(nombreCorto(x)));
  const de = (estado) => docs.filter((x) => x.doc && x.estado === estado);
  const partes = [];
  const incluido = de("incluido");
  if (incluido.length) partes.push(`Ya incluido: el alta de ${lista(incluido.map(alta))} es la versión de este decreto.`);
  for (const x of de("anterior")) partes.push(`Anterior al registro de ${alta(x)}, que entró con su versión del ${fechaLarga(x.version)}.`);
  for (const x of de("pendiente")) partes.push(`Sin commit todavía en ${esc(nombreCorto(x))}: su versión en OpenCodice es del ${fechaLarga(x.version)}, anterior a este decreto.`);
  const fuera = docs.filter((x) => !x.doc);
  if (fuera.length) partes.push(`${lista(fuera.map((x) => esc(x.clave)))} no ${fuera.length === 1 ? "está" : "están"} en el registro de OpenCodice.`);
  return partes.join(" ") || "Sin commit.";
}

const tituloDecreto = (e) => e.tema ?? tituloSinDecreto(e.decreto.titulo);

function conteosDecreto(e) {
  if (!e.cad) return "";
  if (!e.cad.expediente) return "sin expediente del SIL identificado con certeza";
  const xs = e.cad.votos
    .filter((v) => v.principal)
    .map((v) => {
      const k = Object.fromEntries((v.principal.votacion.counts ?? []).map((o) => [o.option, o.value]));
      return `${esc(v.camara.nombre)} <span class="si">${numero(k.yes)}</span>–<span class="no">${numero(k.no)}</span>`;
    });
  return xs.length ? xs.join(" · ") : "sin votación nominal en el SIL";
}

function filaDecreto(e, { documento = null } = {}) {
  const d = e.decreto;
  const otros = e.docs.filter((x) => x.clave !== documento);
  const leyes = documento
    ? otros.length
      ? `reforma también ${lista(otros.map((x) => (x.doc ? `<a href="${esc(urlDocumento(x.clave))}">${esc(nombreCorto(x))}</a>` : esc(x.clave))))}`
      : ""
    : lista(e.docs.map((x) => (x.doc ? `<a href="${esc(urlDocumento(x.clave))}">${esc(nombreCorto(x))}</a>` : esc(x.clave))));
  const datos = [conteosDecreto(e), leyes, e.cambio ? "con su commit en el registro" : ""].filter(Boolean).join(" · ");
  return `<li><span class="f">${d.fecha ? fechaLarga(d.fecha) : "sin fecha"}</span><a class="q" href="${esc(e.url)}">${esc(tituloDecreto(e))}</a>${
    datos ? `<span class="d">${datos}</span>` : ""
  }</li>`;
}

// La lista de la Cámara de todo lo que ha reformado al documento desde su
// publicación original, del más reciente al más antiguo: los decretos
// numerados y lo demás que lista (sentencias, acuerdos, declaratorias).
export function cronologiaDe(cronologia, d) {
  if (!cronologia) return null;
  // La fecha de un decreto lleva a su cambio registrado o, si es anterior al
  // alta, a la versión del texto de ese día.
  const conPagina = new Map();
  for (const v of d.versiones ?? []) conPagina.set(v.dia, v);
  for (const c of d.cambios) if (c.tipo === "reforma" || c.tipo === "alta") for (const p of c.publicaciones) conPagina.set(p, c);
  // Si el commit dice el número de su decreto, manda sobre la fecha: dos
  // decretos del mismo día tienen cada uno su commit.
  const porNumero = new Map();
  for (const c of d.cambios) if (c.tipo === "reforma") for (const n of c.decretos) porNumero.set(Number(n), c);
  const filas = [...cronologia.decretos, ...(cronologia.otras ?? [])]
    .map((x) => ({ ...x, cambio: porNumero.get(x.numero) ?? conPagina.get(x.fecha) ?? null }))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.numero ?? 0) - (a.numero ?? 0));
  return { ...cronologia, filas };
}

const paginaDeFecha = (c) =>
  c.clase === "version" ? "versión del texto" : c.original ? "texto original" : c.tipo === "alta" ? "alta en el registro" : "reforma registrada";
const FORMATO_ARCHIVO = { pdf: "PDF", word: "Word", imagen: "imagen del Diario" };
const fechaBreve = (iso) => new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

function archivosPublicacion(p) {
  return p.archivos.map((a) => `<a href="${esc(a.url)}">${FORMATO_ARCHIVO[a.formato] ?? esc(a.formato)}</a>`);
}

function filaCronologia(x) {
  const [principal, ...resto] = [...x.publicaciones].sort((a, b) => Number(Boolean(a.etiqueta)) - Number(Boolean(b.etiqueta)));
  const datos = [
    x.numero ? `decreto ${numero(x.numero)}` : esc(x.clase ?? x.seccion ?? ""),
    ...archivosPublicacion(principal),
    ...resto.map((p) => {
      const archivos = archivosPublicacion(p);
      return `${esc(p.etiqueta ?? "otra publicación")} del ${esc(fechaBreve(p.fecha))}${archivos.length ? ` (${archivos.join(", ")})` : ""}`;
    }),
    x.proceso_legislativo ? `<a href="${esc(x.proceso_legislativo)}">proceso legislativo</a>` : "",
    x.cambio ? `<a href="${esc(urlCambio(x.cambio))}">${paginaDeFecha(x.cambio)}</a>` : "",
  ].filter(Boolean);
  const fecha = esc(fechaLarga(x.fecha));
  return `<li><span class="f">${x.cambio ? `<a href="${esc(urlCambio(x.cambio))}">${fecha}</a>` : fecha}</span><span class="q">${esc(x.titulo)}</span><span class="d">${datos.join(" · ")}</span></li>`;
}

// En la página de cada documento: todo lo que lo ha reformado desde que se
// publicó, tenga o no versión de su texto.
function seccionCronologia(m, d) {
  const c = cronologiaDe(m.vinculos?.cronologias.get(d.clave), d);
  if (!c?.filas.length) return "";
  const decretos = c.decretos.length;
  const conPagina = c.filas.filter((x) => x.cambio).length;
  const escaneados = c.filas.filter((x) => x.escaneado).length;
  const otras = c.filas.length - decretos;
  const original = c.original
    ? ` desde su publicación el ${fechaLarga(c.original.fecha)}${
        c.original.publicaciones[0].archivos.length ? ` (${archivosPublicacion(c.original.publicaciones[0]).join(", ")})` : ""
      }`
    : "";
  const sinDecreto = c.notas_sin_decreto ?? [];
  return `<h2 id="cronologia">Todas sus reformas</h2>
<p>
  ${decretos === 1 ? "El decreto que lo ha reformado" : `Los ${numero(decretos)} decretos que lo han reformado`}${original}, según
  <a href="${esc(c.url)}">la lista que lleva la Cámara de Diputados</a>${
    otras ? `, con ${plural(otras, "publicación más", "publicaciones más")} que esa lista recoge (sentencias, acuerdos o declaratorias)` : ""
  }. ${
    conPagina
      ? `${conPagina === 1 ? "Una lleva en su fecha el enlace" : `${numero(conPagina)} llevan en su fecha el enlace`} a la versión del texto o al cambio registrado de ese día; de las demás solo se enlaza el decreto.`
      : "Aquí solo se enlaza cada decreto: de esas fechas no hay versión del texto."
  }${
    escaneados ? ` ${escaneados === 1 ? "Uno existe" : `${numero(escaneados)} existen`} solo como imagen del Diario Oficial: no se transcribe.` : ""
  }${
    sinDecreto.length
      ? ` El texto vigente anota además ${plural(sinDecreto.length, "fecha de reforma", "fechas de reforma")} que la lista no trae: ${lista(sinDecreto.map((f) => esc(fechaBreve(f))))}.`
      : ""
  }
</p>
<details class="anteriores">
<summary>Ver ${c.filas.length === 1 ? "la publicación" : `las ${numero(c.filas.length)} publicaciones`}</summary>
<ul class="decretos">
${c.filas.map(filaCronologia).join("\n")}
</ul>
</details>`;
}

const listaDecretos = (es, opciones) => `<ul class="decretos">\n${es.map((e) => filaDecreto(e, opciones)).join("\n")}\n</ul>`;

// En la página de cada documento: sus decretos, con o sin commit.
function seccionDecretos(m, d) {
  const es = (m.decretos ?? []).filter((e) => e.docs.some((x) => x.clave === d.clave));
  if (!es.length) return "";
  const sin = es.filter((e) => !e.cambio).length;
  return `<h2 id="decretos">Sus decretos</h2>
<p>
  ${es.length === 1 ? "El decreto del DOF que lo reformó" : `Los ${numero(es.length)} decretos del DOF que lo reformaron`}, según
  <a href="https://github.com/${ORG}/congreso-mexicano">${ORG}/congreso-mexicano</a>, con su proceso legislativo.${
    sin ? ` ${sin === es.length ? (sin === 1 ? "Es anterior" : "Son anteriores") : `${numero(sin)} ${sin === 1 ? "es anterior" : "son anteriores"}`} a su alta: no ${sin === 1 ? "tiene" : "tienen"} commit, pero sí su cadena hasta el DOF.` : ""
  }
</p>
${listaDecretos(es, { documento: d.clave })}`;
}

function indiceDecretos(m, generada) {
  const es = m.decretos ?? [];
  const porAño = agrupar(es, (e) => (e.decreto.fecha ?? "").slice(0, 4));
  const cuerpo = `${INTRO}
${pestañas("/decretos/", cuentas(m))}
${avisoFallas(m.fallas)}
<p>
  Los decretos del Diario Oficial de la Federación que reformaron alguna ley del registro, según
  <a href="https://github.com/${ORG}/congreso-mexicano">${ORG}/congreso-mexicano</a>, cada uno con su proceso
  legislativo. Casi todos son anteriores al alta de su ley y no tienen commit: su página lleva la
  cadena de la iniciativa al DOF y los artículos que anotan las notas de reforma de esa fecha.
</p>
${
  porAño.length
    ? porAño.map(([año, xs]) => `<h3 class="grupo" id="a${año}">${año}</h3>\n${listaDecretos(xs)}`).join("\n")
    : '<p class="tenue">No se pudieron leer los decretos de congreso-mexicano.</p>'
}`;
  return pagina({
    url: `${BASE}/decretos/`,
    titulo: "Decretos",
    h1: "Bitácora: decretos",
    descripcion: "Los decretos del DOF que reformaron las leyes de OpenCodice, con su proceso legislativo: iniciativa, comisión, votaciones y publicación.",
    cuerpo,
    generada,
  });
}

// Los artículos de cada documento según sus notas de reforma de esa fecha, y
// su línea de vida.
function articulosDecreto(e) {
  const varios = e.docs.length > 1;
  return e.docs
    .map((x) => {
      const titulo = varios ? `<h3>${x.doc ? `<a href="${esc(urlDocumento(x.clave))}">${esc(x.doc.nombre)}</a>` : esc(x.clave)}</h3>\n` : "";
      if (!x.doc) return `${titulo}<p class="tenue">No está en el registro de OpenCodice.</p>`;
      if (!x.claves?.length) return `${titulo}<p class="tenue">Sus notas de reforma no anotan artículos con fecha del ${fechaLarga(x.publicacion)}.</p>`;
      const vida = x.doc.vida;
      const nombres = x.claves.map((k) => vida?.articulos.find((a) => a.clave === k)?.etiqueta ?? k);
      const juntos = x.mismoDia.length
        ? ` <span class="tenue">Ese día el DOF publicó ${plural(x.mismoDia.length + 1, "decreto", "decretos")} sobre este documento y sus notas de reforma los juntan en una sola fecha: estos artículos son de todos ellos.</span>`
        : "";
      const svg = vida ? htmlLineaVida(vida, x.claves, [x.publicacion], { sigla: x.doc.sigla }) : "";
      return `${titulo}<p>${plural(x.claves.length, "artículo", "artículos")}, según las notas de reforma de su texto vigente: ${esc(lista(nombres))}.${juntos}</p>
${svg ? `${textoVida(vida, x.doc.linea)}\n${svg}\n${restoVida(vida, x.claves, x.clave)}` : ""}
<p class="tenue">Dónde están y cuántas reformas lleva cada artículo: <a href="${esc(urlDocumento(x.clave))}#articulos-reformas">${esc(x.doc.nombre)}</a>.</p>`;
    })
    .join("\n");
}

const TITULO_H1 = 120;

function paginaDecreto(e, m, vinculos, generada) {
  const d = e.decreto;
  const cad = e.cad;
  // Sin tema, el título mismo si es corto; si no, la fecha.
  const titulo = tituloSinDecreto(d.titulo);
  const h1 = e.tema ?? (titulo.length <= TITULO_H1 ? titulo : `Decreto del ${fechaLarga(d.fecha)}`);
  const dof = d.url ? `<a href="${esc(d.url)}">DOF, ${fechaLarga(d.fecha)}</a>` : `DOF, ${fechaLarga(d.fecha)}`;
  const leyes = e.docs.map((x) => (x.doc ? `<a href="${esc(urlDocumento(x.clave))}">${esc(x.doc.nombre)}</a>` : esc(x.clave)));
  const sinRegistro = e.docs.every((x) => x.estado === "incluido" || x.estado === "anterior");
  const secciones = [];
  if (cad) {
    secciones.push(`<h2 id="cadena">La cadena del decreto</h2>
<p class="tenue">Cada paso con su fecha y los días desde el anterior. Un paso sin dato queda vacío, con su motivo.</p>
<div class="ancho">
${htmlCadena(cad)}
</div>`);
    const quien = htmlQuien(cad);
    if (quien) secciones.push(`<h2 id="iniciativas">Quién la propuso</h2>\n${quien}`);
    const votos = htmlVotos(vinculos, cad);
    if (votos) secciones.push(`<h2 id="votos">Cómo votaron</h2>\n${votos}`);
    const estados = htmlCongresos(cad);
    if (estados) secciones.push(`<h2 id="estados">Los congresos locales</h2>\n${estados}`);
  }
  secciones.push(`<h2 id="articulos">Artículos que tocó</h2>\n${articulosDecreto(e)}`);
  if (e.proceso) {
    secciones.push(`<h2 id="proceso">Proceso legislativo</h2>
<p class="tenue">Del Diario Oficial de la Federación y del Sistema de Información Legislativa (SIL) de Gobernación, según <a href="https://github.com/${ORG}/congreso-mexicano">${ORG}/congreso-mexicano</a>.</p>
${bloqueProceso(e.proceso, "h3", vinculos, { resumido: Boolean(cad?.expediente) })}`);
  }
  const cuerpo = `<p class="titulo-dof">${h1 === titulo ? dof : `«${esc(d.titulo)}» — ${dof}`}</p>
<p>${e.docs.length === 1 ? "Reforma" : "Reforma estas leyes"}: ${lista(leyes)}.</p>
${sinRegistro ? `<p class="tenue">Es anterior a que OpenCodice registrara ${e.docs.length === 1 ? "esta ley" : "estas leyes"}: no tiene commit propio ni texto de antes y después. Su texto está en el decreto del DOF.</p>` : ""}
${secciones.join("\n")}`;
  const sobre = `<p class="sobre"><a href="${BASE}/decretos/">Decretos</a> · DOF, ${fechaLarga(d.fecha)}</p>`;
  return pagina({
    url: urlDecreto(d),
    tipo: "article",
    tarjeta: { etiqueta: "Decreto", detalle: `${tituloSinDecreto(d.titulo)}. DOF, ${fechaLarga(d.fecha)}.` },
    titulo: `${h1} · DOF ${fechaLarga(d.fecha)}`,
    h1,
    descripcion: `Decreto del DOF del ${fechaLarga(d.fecha)} y su proceso legislativo: ${tituloSinDecreto(d.titulo)}.`,
    cuerpo,
    sobre,
    generada,
  });
}

// ------------------------------------------------------------------ máquinas

const NOTA_LINEA =
  " Un cambio con `verificacion` es de un documento con su historia completa (un commit por publicación desde su texto original): su `fecha` es el día de la publicación al mediodía UTC (1970-01-02 si es anterior a 1970), no cuándo se registró, así que su fecha es `publicacion`. `verificacion` es `extraido` (el texto de ese día sale del PDF consolidado de la Cámara de Diputados) o `reconstruido` (no se conserva un PDF consolidado con el texto de ese día: el texto se armó aplicando cada decreto sobre la transcripción de `transcripcion`, cotejada contra el decreto); `parrafos_sin_cotejar`, `parrafos_cotejo_optico` y `parrafos_distintos_del_decreto` cuentan párrafos del texto completo en esa fecha. `decretos` son los números que da la Cámara al decreto; `transitorios`, los archivos de transitorios que el commit agrega o cambia. `tipo` erratas es una fe de erratas o aclaración publicada (`nombre_tipo`), y un `alta` con `verificacion` es el texto original del documento.";

// Lo que solo traen los commits de una línea del tiempo; nada en los demás.
function datosLinea(c) {
  if (!c.linea) return {};
  const base = c.textosTransitorios ?? {};
  return {
    nombre_tipo: nombreClase(c),
    verificacion: c.verificacion,
    parrafos_sin_cotejar: c.parrafosSinCotejar ?? undefined,
    parrafos_cotejo_optico: c.parrafosCotejoOptico ?? undefined,
    parrafos_distintos_del_decreto: c.parrafosDistintos ?? undefined,
    transcripcion: c.transcripcion ?? undefined,
    decretos: c.decretos,
    decreto_titulo: c.tituloDecreto ?? undefined,
    decreto_fuentes: c.decretoFuentes,
    decreto_sha256: c.decretoSha256,
    transitorios: c.transitorios.map((k) => (base[k]?.ruta ? gh(c.repo, `/blob/${c.sha}/${base[k].ruta}`) : k)),
    transitorios_sin_leer: c.transitoriosSinLeer.length ? c.transitoriosSinLeer : undefined,
  };
}

function cambiosJson(m, generada) {
  return JSON.stringify(
    {
      generada,
      nota: `Cambios a documentos de los repos de datos de OpenCodice, leídos de los trailers de cada commit. Un mismo hecho puede estar en dos repos: comparten Documento, Tipo y Publicacion. menor: solo cambió la metadata (Tipo metadatos, o una corrección sin artículos corregidos). ajuste_inicial: corrección o cambio de metadatos de los primeros días del documento (a lo más 7 días después de su alta en el mismo repo y antes de su primera reforma); alta es el sha del alta al que se pliega.${
        m.cambios.some((c) => c.linea) ? NOTA_LINEA : ""
      }`,
      cambios: m.cambios
        .slice()
        .sort((a, b) => cuando(b).localeCompare(cuando(a)) || (a.repo === b.repo ? a.orden - b.orden : 0))
        .map((c) => ({
          repo: c.repo,
          sha: c.sha,
          fecha: c.fecha,
          documento: c.documento,
          nombre: c.doc.nombre,
          tipo: c.tipo,
          publicacion: c.publicaciones,
          publicacion_origen: c.origen,
          medio: c.medio,
          articulos_adicionados: c.adicionados,
          articulos_modificados: c.modificados,
          articulos_derogados: c.derogados,
          articulos_corregidos: c.corregidos,
          fuente: c.fuente,
          fuente_sha256: c.sha256,
          extractor: c.extractor,
          clase: c.clase,
          menor: c.menor,
          ajuste_inicial: Boolean(c.alta),
          alta: c.alta?.sha ?? null,
          archivos_metadata: c.menor ? c.archivosMetadata.map((a) => a.ruta) : [],
          pagina: `${SITIO}${urlCambio(c)}`,
          commit: urlCommit(c),
          ...datosLinea(c),
        })),
      nota_versiones: "Versiones anteriores al alta de cada documento, de los tags {documento}/{publicacion} del repositorio leyes-federales: texto reconstruido de copias archivadas del PDF oficial, no verificado por la vigilancia. Su llave es (documento, publicacion): un tag se puede regenerar y su sha cambia.",
      versiones: (m.versiones ?? [])
        .slice()
        .sort((a, b) => b.dia.localeCompare(a.dia) || a.documento.localeCompare(b.documento))
        .map((c) => ({
          documento: c.documento,
          nombre: c.doc.nombre,
          publicacion: c.dia,
          publicacion_origen: c.origen,
          medio: c.medio,
          primera: c.primera,
          articulos_adicionados: c.adicionados,
          articulos_modificados: c.modificados,
          articulos_retirados: c.retirados,
          fuente: c.fuente,
          fuente_sha256: c.sha256,
          extractor: c.extractor,
          pagina: `${SITIO}${urlCambio(c)}`,
        })),
    },
    null,
    1,
  );
}

// El momento de una entrada del Atom: cuándo se registró o, en una línea del
// tiempo, el día de su publicación (su fecha de git puede ser 1970).
const actualizado = (c) => new Date(c.linea ? `${c.dia}T12:00:00Z` : c.fecha).toISOString();

// El sha de un commit de una línea del tiempo cambia si la cadena se
// regenera; su entrada se identifica por lo que no cambia.
const idAtom = (c) =>
  c.linea ? `tag:constitucion.app,2026:${c.documento}/${c.dia}${c.decretos.length ? `/${c.decretos.join("-")}` : ""}` : `${SITIO}${urlCambio(c)}`;

function atom(m, generada) {
  const desde = sumarDias(generada.slice(0, 10), -DIAS_NOVEDAD);
  const reformas = m.cambios
    .filter((c) => c.tipo === "reforma" && c.principal && (!c.linea || c.dia >= desde))
    .sort((a, b) => cuando(b).localeCompare(cuando(a)))
    .slice(0, REFORMAS_EN_ATOM);
  const x = (s) => esc(s);
  const entradas = reformas
    .map((c) => {
      const url = `${SITIO}${urlCambio(c)}`;
      const titulo = `${c.doc.nombre}: ${tituloCambio(c).replace(/^Reforma/, "reforma")}`;
      return `  <entry>
    <id>${x(idAtom(c))}</id>
    <title>${x(titulo)}</title>
    <link href="${x(url)}" />
    <updated>${actualizado(c)}</updated>
    <summary>${x(`${resumenCambio(c).replace(/<[^>]+>/g, "")}.`)}</summary>
  </entry>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="es-MX">
  <id>${SITIO}${BASE}/</id>
  <title>Reformas — OpenCodice</title>
  <link href="${SITIO}${BASE}/" />
  <link rel="self" href="${SITIO}${BASE}/reformas.xml" />
  <updated>${reformas[0] ? actualizado(reformas[0]) : generada}</updated>
${entradas}
</feed>
`;
}

// ------------------------------------------------------------------ salida

// Archivos de la bitácora: ruta relativa a public/ → contenido.
export function paginasBitacora(m, generada, vinculos) {
  m.decretos = registroDecretos(m, vinculos);
  m.vinculos = vinculos?.ok ? vinculos : null;
  const archivos = new Map();
  archivos.set("bitacora/index.html", indiceReformas(m, generada));
  archivos.set(
    "bitacora/correcciones.html",
    indicePorMes(m, generada, {
      ruta: "/correcciones",
      filtro: (c) => c.clase === "correccion",
      titulo: "Correcciones de extracción",
      h1: "Bitácora: correcciones",
      descripcion: "Las correcciones de extracción de OpenCodice: la misma ley, mejor leída de su PDF oficial.",
      texto: `<p>
  En una corrección la ley no cambió: el mismo PDF oficial se leyó mejor porque se arregló el
  extractor. Se listan por la fecha en que se registraron.
</p>
<p class="tenue">
  No están aquí los ajustes iniciales (las correcciones de los primeros días de cada documento,
  que se listan con <a href="${BASE}/altas">su alta</a>) ni los cambios que solo tocaron la metadata,
  que están en <a href="${BASE}/metadatos">su propia lista</a>.
</p>`,
    }),
  );
  archivos.set(
    "bitacora/metadatos.html",
    indicePorMes(m, generada, {
      ruta: "/metadatos",
      filtro: (c) => c.clase === "metadatos",
      titulo: "Cambios de metadatos",
      h1: "Bitácora: metadatos",
      descripcion: "Los cambios de OpenCodice que solo tocaron la metadata de un documento, no el texto de sus artículos.",
      texto: `<p>
  Cambios menores: solo cambió la metadata de un documento (su índice de artículos, sus segmentos o
  sus notas de reforma), no el texto de ningún artículo. Los de los primeros días de cada documento
  están con <a href="${BASE}/altas">su alta</a>.
</p>`,
    }),
  );
  archivos.set(
    "bitacora/altas.html",
    indicePorMes(m, generada, {
      ruta: "/altas",
      filtro: (c) => (c.tipo === "alta" || c.tipo === "retiro") && c.principal,
      titulo: "Altas y retiros",
      h1: "Bitácora: altas y retiros",
      descripcion: "Los documentos que entraron a OpenCodice o salieron de él.",
      texto: `<p>
  Un alta es la entrada de un documento: desde ahí empieza su historia. Un retiro es su salida,
  cuando su extracción deja de reproducir fielmente el PDF oficial. Bajo cada alta están sus
  ajustes iniciales: las correcciones de su lectura en los días siguientes.${
    m.cambios.some((c) => c.original)
      ? " El texto original de un documento con su historia completa no es una entrada al registro: es el documento como se publicó, y va con su fecha de publicación."
      : ""
  }
</p>`,
    }),
  );
  archivos.set("bitacora/documentos.html", indiceDocumentos(m, generada));
  for (const d of m.documentos.values()) {
    archivos.set(`bitacora/${d.clave}/index.html`, paginaDocumento(m, d, generada));
    for (const c of d.cambios) archivos.set(`bitacora/${d.clave}/${c.id}.html`, paginaCambio(c, generada, vinculos));
    archivos.set(`bitacora/${d.clave}/index.md`, mdDocumento(d, m.vinculos?.cronologias.get(d.clave)));
    for (const c of d.cambios) archivos.set(`bitacora/${d.clave}/${c.id}.md`, mdCambio(c, vinculos));
    for (const c of d.versiones ?? []) {
      archivos.set(`bitacora/${d.clave}/${c.id}.html`, paginaVersion(c, generada));
      archivos.set(`bitacora/${d.clave}/${c.id}.md`, mdCambio(c, null));
    }
  }
  archivos.set("bitacora/index.md", mdReformas(m));
  archivos.set("bitacora/decretos/index.html", indiceDecretos(m, generada));
  for (const e of m.decretos) if (!e.cambio) archivos.set(`bitacora/decretos/${e.decreto.id}.html`, paginaDecreto(e, m, vinculos, generada));
  archivos.set("bitacora/cambios.json", cambiosJson(m, generada));
  archivos.set("bitacora/reformas.xml", atom(m, generada));
  return archivos;
}

// ------------------------------------------------------------------ markdown

// La versión en Markdown de cada página de la bitácora, para agentes: la
// sirve el Worker a quien pide `Accept: text/markdown` y la enlaza cada página
// con `rel="alternate"`. Los mismos datos que el HTML, sin el proceso
// legislativo (está en congreso-mexicano) y con el diff como texto.

const sinHtml = (s) =>
  String(s ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const frente = (campos) =>
  `---\n${Object.entries(campos)
    .filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : JSON.stringify(v)}`)
    .join("\n")}\n---\n`;

const urlLey = (doc, clave) => `${SITIO}/ley/${doc}${clave ? `/${clave}` : ""}`;

const lineaMd = (c, conDocumento) =>
  `- ${fechaPublicacion(c) ?? c.dia} · ${conDocumento ? `${c.doc.nombre} · ` : ""}${tituloCambio(c)} · ${sinHtml(resumenCambio(c))} · ${SITIO}${urlCambio(c)}`;

// El proceso legislativo de un cambio, en Markdown: lo mismo que la cadena de
// la página (decreto, expediente, votación principal de cada cámara,
// iniciativas), sin interpretar nada.
const SENTIDO_MD = { yes: "a favor", no: "en contra", abstain: "abstenciones", absent: "ausentes" };

function mdProceso(c, vinculos) {
  const ps = vinculosDe(vinculos, c);
  if (!ps.length) return null;
  const lineas = [];
  for (const p of ps) {
    const d = p.decreto;
    lineas.push(`- Decreto${d.fecha ? ` del DOF del ${d.fecha}` : ""}: ${d.titulo ?? d.id}${d.url ? ` (${d.url})` : ""}`);
    for (const x of p.expedientes) {
      if (!x.expediente) continue;
      lineas.push(`- Expediente del SIL: ${SITIO}${urlExpediente(x.expediente.id)}`);
      for (const g of x.votaciones) {
        const e = votacionPrincipal(g.votaciones);
        if (!e) continue;
        const v = e.votacion;
        const cuenta = (v.counts ?? [])
          .filter((k) => SENTIDO_MD[k.option] && k.value)
          .map((k) => `${k.value} ${SENTIDO_MD[k.option]}`)
          .join(", ");
        lineas.push(`- Votación en ${g.nombre ?? "el Congreso"}${v.start_date ? ` (${v.start_date})` : ""}: ${cuenta || "sin conteo"}. ${SITIO}${urlVotacion(v.id)}`);
      }
      for (const g of x.economicas) lineas.push(`- ${g.nombre ?? "El Congreso"}: ${plural(g.n, "votación económica", "votaciones económicas")}, sin votos nominales.`);
      for (const i of x.iniciativas.slice(0, 5)) {
        const quien = (i.autores ?? []).map((a) => `${a.nombre}${a.partido ? ` (${a.partido})` : ""}`).join(", ");
        lineas.push(`- Iniciativa${i.fecha ? ` del ${i.fecha}` : ""}: ${i.denominacion}${quien ? ` Presentada por ${quien}.` : ""}`);
      }
      if (x.iniciativas.length > 5) lineas.push(`- Y ${x.iniciativas.length - 5} iniciativas más en el expediente.`);
    }
    if (!p.expedientes.length && p.candidatos.length) lineas.push(`- Su expediente del SIL no se identificó con certeza (${p.candidatos.length} posibles).`);
    if (p.legislaturas?.aprobaron?.length) lineas.push(`- Congresos locales que la aprobaron: ${p.legislaturas.aprobaron.length}.`);
  }
  return `## Proceso legislativo\n\n${lineas.join("\n")}`;
}

function mdCambio(c, vinculos) {
  const claves = articulosDe(c);
  const estado = Object.fromEntries(ESTADO_ARTICULO.flatMap(([k, uno]) => c[k].map((a) => [a, uno])));
  const partes = [
    frente({
      documento: c.documento,
      nombre: c.doc.nombre,
      tipo: c.tipo,
      clase: c.clase,
      publicacion: c.publicaciones,
      medio: c.medio,
      registrado: c.tipo === "version" ? null : c.registrado,
      decretos: c.decretos,
      decreto_fuentes: c.decretoFuentes,
      decreto_sha256: c.decretoSha256,
      verificacion: c.verificacion,
      parrafos_sin_cotejar: c.parrafosSinCotejar,
      parrafos_cotejo_optico: c.parrafosCotejoOptico,
      parrafos_distintos_del_decreto: c.parrafosDistintos,
      transcripcion: c.transcripcion,
      transitorios: c.transitorios,
      fuente: c.fuente,
      fuente_sha256: c.sha256,
      extractor: c.extractor,
      commit: urlCommit(c),
      pagina: `${SITIO}${urlCambio(c)}`,
      texto_vigente: c.doc.retirado ? null : urlLey(c.documento),
    }),
    `# ${tituloCambio(c)}: ${c.doc.nombre}`,
    `${sinHtml(resumenCambio(c))}.`,
  ];
  if (c.tipo === "version") {
    partes.push(
      "Versión anterior al alta del documento, reconstruida de una copia del PDF oficial que guardó el Internet Archive; no pasó por la verificación de cada reforma nueva. Las diferencias son contra la versión anterior que se conserva, que puede no ser la reforma inmediata anterior. La rama del histórico se puede regenerar: la referencia estable es el documento y su fecha de publicación.",
    );
  }
  if (c.otros.length) partes.push(`El mismo hecho está registrado también en ${c.otros.map((o) => `${o.repo} (${SITIO}${urlCambio(o)}.md)`).join(", ")}.`);
  if (c.alta) partes.push(`Ajuste inicial del alta: ${SITIO}${urlCambio(c.alta)}.md`);
  if (c.linea) partes.push(mdLinea(c));
  const proceso = mdProceso(c, vinculos);
  if (proceso) partes.push(proceso);
  const transitorios = mdTransitorios(c);
  if (c.tipo === "alta" || c.tipo === "retiro" || c.primera || !claves.length) {
    if (transitorios) partes.push(transitorios);
    if (!c.doc.retirado) partes.push(`Índice y texto vigente: ${urlLey(c.documento)}`);
    return `${partes.join("\n\n")}\n`;
  }
  const mostrados = claves.slice(0, DIFERENCIAS_MAX);
  for (const k of mostrados) {
    const t = c.textos[k];
    const enlace = estado[k] === "Derogado" || estado[k] === "Retirado" || c.doc.retirado ? "" : `\n\nTexto vigente: ${urlLey(c.documento, k)}`;
    const titulo = (encabezado(t?.despues) ?? encabezado(t?.antes) ?? c.etiquetas[k] ?? k).replace(/[.\s]+$/, "");
    partes.push(`## ${titulo} (${(estado[k] ?? "").toLowerCase()})${enlace}

\`\`\`\`diff
${t ? diferenciaTexto(t.antes, t.despues) : "(sin texto)"}
\`\`\`\``);
  }
  if (claves.length > mostrados.length) partes.push(`Y ${claves.length - mostrados.length} artículos más, en el commit: ${urlCommit(c)}`);
  if (transitorios) partes.push(transitorios);
  return `${partes.join("\n\n")}\n`;
}

// Lo que dice un commit de una línea del tiempo de sí mismo: su decreto y
// cómo se obtuvo su texto.
function mdLinea(c) {
  const v = textoVerificacion(c);
  const lineas = [];
  if (c.tituloDecreto) lineas.push(`- ${c.tipo === "reforma" ? "Decreto" : "Publicación"}: ${c.tituloDecreto}`);
  if (c.decretos.length) {
    lineas.push(`- ${c.tipo === "erratas" ? "Corrige el decreto con el número" : c.decretos.length === 1 ? "Número" : "Números"}${c.tipo === "erratas" ? "" : " en la lista de la Cámara de Diputados"}: ${c.decretos.join(", ")}`);
  }
  for (const u of c.decretoFuentes) lineas.push(`- ${c.tipo === "reforma" ? "Texto del decreto" : "Texto publicado"}: ${u}`);
  lineas.push(`- Verificación: ${v.nombre.toLowerCase()}${v.explicacion ? ` (${v.explicacion})` : ""}.${v.cuenta ? ` ${v.cuenta}` : ""}`);
  if (c.transcripcion) lineas.push(`- Transcripción: ${urlTranscripcion(c.transcripcion) ?? c.transcripcion}`);
  return `## ${c.tipo === "reforma" ? "Decreto y verificación" : "Publicación y verificación"}\n\nLa fecha de este cambio es la de su publicación: en este documento cada commit es una publicación, no un registro.\n\n${lineas.join("\n")}`;
}

function mdTransitorios(c) {
  if (!c.transitorios?.length && !c.transitoriosSinLeer?.length) return null;
  const partes = ["## Transitorios"];
  for (const k of c.transitorios) {
    const t = c.textosTransitorios?.[k];
    if (!t?.ruta) continue;
    const nuevo = t.antes == null;
    const archivo = `${gh(c.repo, `/blob/${c.sha}/${t.ruta}`)}`;
    if (t.despues == null) partes.push(`### ${t.ruta}\n\nNo está en este commit.`);
    else if (nuevo) partes.push(`### ${t.ruta} (agregado)\n\nArchivo: ${archivo}\n\n${t.despues.trim().replace(/^#{1,6} /gm, "#### ")}`);
    else partes.push(`### ${t.ruta} (modificado)\n\nArchivo: ${archivo}\n\n\`\`\`\`diff\n${diferenciaTexto(t.antes, t.despues)}\n\`\`\`\``);
  }
  if (c.transitoriosSinLeer.length) partes.push(`Faltan por leer del decreto: ${c.transitoriosSinLeer.join(", ")}.`);
  return partes.join("\n\n");
}

function mdDocumento(d, cronologia) {
  return `${frente({
    documento: d.clave,
    nombre: d.nombre,
    sigla: d.sigla,
    retirado: d.retirado || null,
    texto_vigente: d.retirado ? null : urlLey(d.clave),
    pagina: `${SITIO}${urlDocumento(d.clave)}`,
  })}
# ${d.nombre}: historia en OpenCodice

${
  d.linea
    ? `Su historia completa desde su texto original, publicado el ${d.cambios.at(-1).dia}: un commit por publicación (cada reforma y cada fe de erratas), del más reciente al más antiguo. La fecha de cada uno es la de su publicación. Los que no salen del PDF consolidado de la Cámara de Diputados se reconstruyeron aplicando cada decreto; cada página dice su nivel de verificación.`
    : "Cada cambio desde su alta, del más reciente al más antiguo."
} Cada uno tiene su página en Markdown (la URL con \`.md\`) con la diferencia de su texto.

${d.cambios
  .filter((c) => c.clase !== "ajuste")
  .map((c) => lineaMd(c, false))
  .join("\n")}
${
  d.versiones?.length
    ? `
## Versiones anteriores a su alta

Reconstruidas de las copias del PDF oficial que guardó el Internet Archive (repositorio ${REPO_VERSIONES}, tags ${d.clave}/{fecha}). Solo las versiones de las que se conserva una copia.

${d.versiones.map((c) => lineaMd(c, false)).join("\n")}
`
    : ""
}${mdCronologia(cronologiaDe(cronologia, d))}`;
}

function mdCronologia(c) {
  if (!c?.filas.length) return "";
  const linea = (x) => {
    const archivos = x.publicaciones.flatMap((p) => p.archivos.map((a) => `[${p.etiqueta ? `${p.etiqueta}, ` : ""}${FORMATO_ARCHIVO[a.formato] ?? a.formato}](${a.url})`));
    const pagina = x.cambio ? ` · [${paginaDeFecha(x.cambio)}](${SITIO}${urlCambio(x.cambio)}.md)` : "";
    return `- ${x.fecha}${x.numero ? ` · decreto ${x.numero}` : x.clase || x.seccion ? ` · ${x.clase ?? x.seccion}` : ""}: ${x.titulo}${archivos.length ? ` · ${archivos.join(" · ")}` : ""}${pagina}`;
  };
  return `
## Todas sus reformas

Los decretos que lo han reformado${c.original ? ` desde su publicación el ${c.original.fecha}` : ""}, según la lista de la Cámara de Diputados (${c.url}). Los que solo existen como imagen del Diario Oficial no se transcriben.

${c.filas.map(linea).join("\n")}
`;
}

function mdReformas(m) {
  const xs = m.cambios.filter((c) => c.tipo === "reforma" && c.principal).sort(porPublicacion);
  return `# Bitácora de reformas de OpenCodice

Las reformas registradas, de la publicación más reciente a la más antigua (${xs.length}). Todos los cambios con sus trailers: ${SITIO}${BASE}/cambios.json. Historia de un documento: ${SITIO}${BASE}/{documento}/index.md.

${xs.map((c) => lineaMd(c, true)).join("\n")}
`;
}

// schema.org/Legislation de un documento vigente, en su página de historia.
function jsonldDocumento(d) {
  const alta = d.cambios.at(-1);
  const ultimo = d.cambios.find((c) => c.fuente) ?? d.cambios[0];
  return {
    "@context": "https://schema.org",
    "@type": "Legislation",
    name: d.nombre,
    alternateName: d.sigla && d.sigla !== d.nombre ? d.sigla : undefined,
    legislationIdentifier: d.clave,
    legislationJurisdiction: d.entidad ? { "@type": "AdministrativeArea", name: d.entidad, containedInPlace: "México" } : "MX",
    legislationLegalForce: { "@id": "https://schema.org/InForce" },
    inLanguage: "es-MX",
    url: urlLey(d.clave),
    encoding: { "@type": "MediaObject", encodingFormat: "text/markdown", contentUrl: `${urlLey(d.clave)}.md` },
    isBasedOn: ultimo?.fuente ?? undefined,
    dateModified: fechaPublicacion(d.cambios.find((c) => c.tipo === "reforma") ?? alta) ?? undefined,
    publisher: { "@type": "Organization", name: "OpenCodice", url: SITIO },
    license: "https://creativecommons.org/publicdomain/zero/1.0/",
  };
}

// Las reformas publicadas más recientemente, para el inicio.
export function ultimasReformas(m, n) {
  return m.cambios
    .filter((c) => c.tipo === "reforma" && c.principal)
    .sort(porPublicacion)
    .slice(0, n)
    .map((c) => ({
      url: urlCambio(c),
      nombre: c.doc.nombre,
      titulo: tituloCambio(c),
      resumen: resumenCambio(c),
      dia: c.dia,
      clave: c.doc.clave,
      tocados: [...c.adicionados, ...c.modificados],
      derogados: c.derogados,
    }));
}

export const historiaDe = (m, clave) => (m?.documentos.has(clave) ? urlDocumento(clave) : null);

// Su texto vigente en /ley (el Worker lo sirve de public/ley/), si se publica.
export const enLey = (m, clave) => (m?.documentos.get(clave) && !m.documentos.get(clave).retirado ? `/ley/${clave}` : null);
