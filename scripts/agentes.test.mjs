// Lo que sirve el Worker a los agentes (/ley, /api, /mcp y las páginas en
// Markdown), sobre un despliegue sintético armado con las mismas funciones
// que escriben los archivos de verdad (`archivosDocumento`, `indiceBusqueda`).

import { paginaTema } from "./tema.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarClave, mapaClaves, resolverClave } from "../worker/claves.js";
import { palabras, raiz, VACIAS, codificar, decodificar } from "../worker/texto.js";
import worker, { prefiereMarkdown } from "../worker/index.js";
import { HERRAMIENTAS } from "../worker/herramientas.js";
import { diferenciaTexto } from "./lib/diferencias.mjs";
import { archivosDocumento, archivosAnteriores, fichaCatalogo } from "./lib/corpus.mjs";
import { indiceBusqueda } from "./lib/busqueda.mjs";
import { modeloCongreso } from "./lib/congreso.mjs";
import { archivosVotos, buscadorDeLeyes, enLoGeneral, filtrosAsuntos, resumenLegisladores, resumenVotaciones } from "./lib/abiertos.mjs";

const art = (n, cuerpo) => `# Artículo ${n}.\n\n${cuerpo}`;
const SHA_REFORMA = "a".repeat(40);
const SHA_ALTA = "b".repeat(40);
const cambios = (doc) => [
  { sha: SHA_REFORMA, tipo: "reforma", clase: "reforma", dia: "2026-11-15", publicacion: ["2026-10-07"], medio: "DOF", bitacora: `https://constitucion.app/bitacora/${doc}/aaaaaaaaaaaa` },
  { sha: SHA_ALTA, tipo: "alta", clase: "alta", dia: "2026-06-09", publicacion: ["2026-06-02"], medio: "DOF", bitacora: `https://constitucion.app/bitacora/${doc}/bbbbbbbbbbbb` },
];

function documento(clave, extra, textos) {
  return {
    clave,
    indice: {
      documento: clave,
      repo: "constitucion-mexicana",
      carpeta: "articulos/",
      fuente: "https://www.diputados.gob.mx/LeyesBiblio/pdf/CPEUM.pdf",
      ...extra,
      articulos: textos.map(([k, t], i) => ({
        clave: k,
        etiqueta: t.split("\n")[0].slice(2),
        ubicacion: i < 2 ? "Título Primero / Capítulo I" : "Título Segundo",
        url: `https://constitucion.app/ley/${clave}/${k}`,
        cambios: k === "004" ? [0, 1] : [1],
        reformas_segun_notas: k === "004" ? ["1974-12-31", "2019-06-06"] : [],
        texto: t,
      })),
      cambios: cambios(clave),
    },
  };
}

const CPEUM = documento("cpeum", { nombre: "Constitución Política de los Estados Unidos Mexicanos", sigla: "CPEUM", ambito: "constitucion", entidad: null, anteriores: { versiones: 2, desde: "2011-06-10", hasta: "2019-06-06" } }, [
  ["001", art("1o", "Toda persona gozará de los derechos humanos.")],
  ["004", art("4o", "La mujer y el hombre son iguales ante la ley.")],
  ["077-bis-35-a", art("77 Bis 35 A", "El salario mínimo se fijará anualmente.")],
]);
const JALISCO = documento("jalisco/constitucion", { nombre: "Constitución de Jalisco", sigla: "Jalisco", ambito: "constitucion-estatal", entidad: "Jalisco" }, [
  ["001", art("1", "El matrimonio es la unión de dos personas.")],
]);

// Un documento con su historia completa: cada commit lleva la fecha de su
// publicación, y las fechas de reforma de cada artículo salen de ellos.
const sha = (letra) => letra.repeat(40);
const publicado = (letra, tipo, dia, extra = {}) => ({ sha: sha(letra), tipo, clase: tipo, dia, publicacion: [dia], medio: "DOF", verificacion: "reconstruido", bitacora: `https://constitucion.app/bitacora/original/${letra.repeat(12)}`, ...extra });
const ORIGINAL = documento("original", { nombre: "Ley con historia completa", sigla: "LHC", ambito: "federal", entidad: null, historia_completa_desde: "1917-02-05" }, [
  ["001", art("1", "Texto que nunca cambió.")],
  ["002", art("2", "Texto reformado en 1950 y aclarado en 1951.")],
  ["003", art("3", "Texto adicionado en 1960.")],
]);
ORIGINAL.indice.cambios = [
  publicado("f", "reforma", "1960-03-01", { decretos: ["2"], verificacion: "extraido" }),
  publicado("e", "erratas", "1951-01-10", { nombre: "Aclaración", decretos: ["1"] }),
  publicado("d", "reforma", "1950-12-20", { decretos: ["1"] }),
  publicado("c", "alta", "1917-02-05"),
];
ORIGINAL.indice.articulos = ORIGINAL.indice.articulos.map(({ reformas_segun_notas, ...a }) => ({
  ...a,
  cambios: { "001": [3], "002": [1, 2, 3], "003": [0] }[a.clave],
  reformas: { "001": [], "002": ["1950-12-20"], "003": ["1960-03-01"] }[a.clave],
}));

const VOTACIONES = [
  {
    id: "sil-1-1", fecha: "2026-09-22", camara: "Cámara de Diputados", asunto: "Reforma constitucional en materia de nacionalidad", resultado: "Aprobado en lo general", en_lo_general: true,
    a_favor: 344, en_contra: 116, abstenciones: 1, ausentes: 38, sin_votar: 0, division: 0.252,
    por_grupo: [{ grupo: "Morena", a_favor: 240, en_contra: 0, abstenciones: 0, ausentes: 13 }, { grupo: "PAN", a_favor: 0, en_contra: 70, abstenciones: 0, ausentes: 2 }],
    votos_con_nombre: true, expediente: "https://constitucion.app/congreso/expedientes/sil-9", decreto: null,
    leyes: [{ documento: "cpeum", nombre: "Constitución Política de los Estados Unidos Mexicanos", url: "https://constitucion.app/ley/cpeum" }],
    url: "https://constitucion.app/congreso/votaciones/sil-1-1",
  },
  {
    id: "sil-1-2", fecha: "2026-09-22", camara: "Cámara de Diputados", asunto: "Reforma constitucional en materia de nacionalidad", resultado: "Aprobado en lo particular", en_lo_general: false,
    a_favor: 300, en_contra: 150, abstenciones: 0, ausentes: 49, sin_votar: 0, division: 0.333, por_grupo: [],
    votos_con_nombre: true, expediente: "https://constitucion.app/congreso/expedientes/sil-9", decreto: null, leyes: [], url: "https://constitucion.app/congreso/votaciones/sil-1-2",
  },
  {
    id: "sil-2-1", fecha: "2026-03-01", camara: "Cámara de Senadores", asunto: "Ley de aguas", resultado: "Aprobado", en_lo_general: true,
    a_favor: 120, en_contra: 0, abstenciones: 0, ausentes: 8, sin_votar: 0, division: 0, por_grupo: [], votos_con_nombre: false, expediente: null, decreto: null, leyes: [],
    url: "https://constitucion.app/congreso/votaciones/sil-2-1",
  },
];
const LEGISLADORES = [
  { id: "ana", nombre: "Ana Pérez", camara: "Cámara de Diputados", grupo: "Morena", entidad: "jalisco", en_funciones: true, estatus: "Activo(a)", votaciones: 300, a_favor: 100, en_contra: 0, abstenciones: 0, ausencias: 200, ausencia: 0.667, iniciativas: 2, iniciativas_aprobadas: 0, url: "https://constitucion.app/congreso/legisladores/ana" },
  { id: "beto", nombre: "Beto Ruiz", camara: "Cámara de Senadores", grupo: "Partido Acción Nacional", entidad: "queretaro", en_funciones: true, estatus: "Activo(a)", votaciones: 400, a_favor: 300, en_contra: 90, abstenciones: 0, ausencias: 10, ausencia: 0.025, iniciativas: 30, iniciativas_aprobadas: 1, url: "https://constitucion.app/congreso/legisladores/beto" },
  { id: "caro", nombre: "Caro Gil", camara: "Cámara de Diputados", grupo: "Morena", entidad: "puebla", en_funciones: false, estatus: "Baja(a)", votaciones: 5, a_favor: 0, en_contra: 0, abstenciones: 0, ausencias: 5, ausencia: 1, iniciativas: 0, iniciativas_aprobadas: 0, url: "https://constitucion.app/congreso/legisladores/caro" },
];
const INICIATIVA = { id: "sil-5", fecha: "2026-09-14", titulo: "En materia de matrimonio igualitario", autores: [{ nombre: "Alma Vega", grupo: "Morena" }], partido: "Morena", estatus: "Pendiente", resultado: "pendiente", leyes: [], buscar: "En materia de matrimonio igualitario" };
const INICIATIVAS = [
  { id: "sil-7", fecha: "2026-10-20", titulo: "Que reforma el artículo 30 de la Constitución, sobre la nacionalidad", autores: [{ nombre: "Beto Ruiz", id: "beto", grupo: "Partido Acción Nacional" }], partido: "PAN", estatus: "Desechada", resultado: "desechado", leyes: ["cpeum"], temas: ["Derechos Humanos"], buscar: "Que reforma el artículo 30 de la Constitución, sobre la nacionalidad" },
  INICIATIVA,
  { id: "sil-3", fecha: "2026-02-01", titulo: "Que expide la Ley de aguas", autores: [{ nombre: "Beto Ruiz", id: "beto", grupo: "Partido Acción Nacional" }], partido: "PAN", estatus: "Pendiente", resultado: "pendiente", leyes: [], buscar: "Que expide la Ley de aguas" },
];
// El modelo de congreso-mexicano del que salen los votos con nombre de las
// dos primeras votaciones; la tercera no los publica.
const voto = (voter_id, option, grupo_fuente) => ({ voter_id, option, grupo_fuente });
const MODELO = modeloCongreso({
  organizaciones: [{ id: "camara-de-diputados", name: "Cámara de Diputados" }],
  personas: [{ id: "ana", name: "Ana Pérez" }, { id: "beto", name: "Beto Ruiz" }, { id: "caro", name: "Caro Gil" }],
  mandatos: [],
  expedientes: [],
  decretos: [],
  votaciones: [
    { id: "sil-1-1", organization_id: "camara-de-diputados", start_date: "2026-09-22", motion: { denominacion: "Que reforma el artículo 30 de la Constitución Política de los Estados Unidos Mexicanos", text: "Aprobado en lo general" }, counts: [{ option: "yes", value: 2 }, { option: "no", value: 1 }], votos_publicados: true,
      votes: [voto("ana", "yes", "Morena"), voto("beto", "no", "PAN"), voto("caro", "yes", "Morena")], votos_faltantes: [{ grupo: "PAN", option: "no", value: 1, nombres_fuente: ["Fulano"] }] },
    { id: "sil-1-2", organization_id: "camara-de-diputados", start_date: "2026-09-22", motion: { denominacion: "Reserva", text: "Aprobado en lo particular" }, counts: [], votos_publicados: true, votes: [voto("ana", "absent", "Morena"), voto("beto", "no", "PAN")] },
    { id: "sil-2-1", organization_id: "camara-de-diputados", start_date: "2026-03-01", motion: { denominacion: "Ley de aguas", text: "Aprobado" }, counts: [], votes: [] },
  ],
});

// Las versiones anteriores al alta de la Constitución: el 1o no cambió desde
// la primera (su texto es el vigente), el 4o cambió en las dos y el 130 Bis
// salió en la segunda; el 77 Bis 35 A no existía.
const version = (publicacion) => ({ publicacion, origen: "portada", medio: "DOF", fuente: `https://web.archive.org/web/${publicacion}/CPEUM.pdf`, fuente_sha256: "c".repeat(64), bitacora: `https://constitucion.app/bitacora/cpeum/v${publicacion}` });
const ANTERIORES = {
  versiones: [version("2011-06-10"), version("2019-06-06")],
  lineas: new Map([
    ["001", [[0, true]]],
    ["004", [[0, art("4o", "El varón y la mujer son iguales ante la ley.")], [1, art("4o", "La mujer y el hombre son iguales ante la ley. Texto de 2019.")]]],
    ["130-bis", [[0, art("130 Bis", "Texto que después se retiró.")], [1, null]]],
  ]),
};

const ARCHIVOS = new Map();
for (const d of [CPEUM, JALISCO, ORIGINAL]) for (const [ruta, contenido] of archivosDocumento(d)) ARCHIVOS.set(`/${ruta}`, contenido);
for (const [ruta, contenido] of archivosAnteriores("cpeum", ANTERIORES)) ARCHIVOS.set(`/${ruta}`, contenido);
ARCHIVOS.set("/bitacora/cpeum/v2019-06-06.md", "# Versión del 6 de junio de 2019\n");
const busqueda = indiceBusqueda([
  ...[CPEUM, JALISCO].map((d) => ({ coleccion: d.clave, tipo: "ley", nombre: d.indice.nombre, ambito: d.indice.ambito, unidades: d.indice.articulos.map((a) => ({ buscar: a.texto })) })),
  { coleccion: "congreso/iniciativa", tipo: "iniciativa", nombre: "Iniciativas", unidades: INICIATIVAS },
  { coleccion: "congreso/votacion", tipo: "votacion", nombre: "Votaciones", unidades: VOTACIONES.map((v) => ({ ...v, buscar: v.asunto })) },
]);
for (const archivos of [busqueda.archivos, archivosVotos(MODELO, VOTACIONES), filtrosAsuntos([{ coleccion: "congreso/iniciativa", tipo: "iniciativa", unidades: INICIATIVAS }])]) {
  for (const [ruta, contenido] of archivos) ARCHIVOS.set(`/${ruta}`, contenido);
}
for (const [ruta, contenido] of Object.entries({
  "/ley/catalogo.json": JSON.stringify({ documentos: [CPEUM, JALISCO, ORIGINAL].map(fichaCatalogo) }),
  "/congreso/votaciones.json": JSON.stringify({ nota: "nota", votaciones: VOTACIONES }),
  "/congreso/legisladores.json": JSON.stringify({ nota: "nota", legisladores: LEGISLADORES }),
  "/llms.txt": "# OpenCodice\n",
  "/tema.html": paginaTema(),
  "/index.html": "<!doctype html><title>Inicio</title>",
  "/bitacora/cpeum/aaaaaaaaaaaa.html": "<!doctype html><title>Reforma</title>",
  "/bitacora/cpeum/aaaaaaaaaaaa.md": "# Reforma del 7 de octubre de 2026\n\n## Proceso legislativo\n",
  "/bitacora/cambios.json": JSON.stringify({
    cambios: [
      { documento: "cpeum", nombre: "CPEUM", tipo: "reforma", menor: false, ajuste_inicial: false, sha: SHA_REFORMA, fecha: "2026-11-15T00:00:00Z", publicacion: ["2026-10-07"], medio: "DOF", articulos_adicionados: [], articulos_modificados: ["004"], articulos_derogados: [], articulos_corregidos: [], pagina: "https://constitucion.app/bitacora/cpeum/aaaaaaaaaaaa" },
      { documento: "cpeum", nombre: "CPEUM", tipo: "alta", menor: false, ajuste_inicial: false, sha: SHA_ALTA, fecha: "2026-06-09T00:00:00Z", publicacion: ["2026-06-02"], medio: "DOF", articulos_adicionados: [], articulos_modificados: [], articulos_derogados: [], articulos_corregidos: [], pagina: "https://constitucion.app/bitacora/cpeum/bbbbbbbbbbbb" },
      ...ORIGINAL.indice.cambios.map((c) => ({ documento: "original", nombre: "LHC", tipo: c.tipo, nombre_tipo: c.nombre, menor: false, ajuste_inicial: false, sha: c.sha, fecha: `${c.dia < "1970-01-02" ? "1970-01-02" : c.dia}T12:00:00Z`, publicacion: c.publicacion, medio: "DOF", verificacion: c.verificacion, decretos: c.decretos ?? [], articulos_adicionados: [], articulos_modificados: ["002"], articulos_derogados: [], articulos_corregidos: [], pagina: c.bitacora })),
    ],
  }),
})) ARCHIVOS.set(ruta, contenido);

const env = {
  ASSETS: {
    async fetch(req) {
      const ruta = decodeURIComponent(new URL(req.url ?? req).pathname);
      const cuerpo = ARCHIVOS.get(ruta) ?? ARCHIVOS.get(`${ruta}.html`) ?? ARCHIVOS.get(ruta === "/" ? "/index.html" : null);
      return cuerpo == null ? new Response("no", { status: 404 }) : new Response(cuerpo, { headers: { "Content-Type": "text/html" } });
    },
  },
};

const pedir = (ruta, init = {}) => worker.fetch(new Request(`https://constitucion.app${ruta}`, init), env);
const md = { headers: { Accept: "text/markdown" } };
const api = async (ruta) => (await pedir(`/api/${ruta}`)).json();

test("claves: las formas en que se escribe un artículo", () => {
  assert.equal(normalizarClave("Artículo 4o."), "4");
  assert.equal(normalizarClave("77 Bis 35 A"), "77-bis-35-a");
  assert.equal(normalizarClave("Regla 2.1.1."), "2.1.1");
  assert.equal(normalizarClave("1/CFF/N"), "1-cff-n");
  const m = mapaClaves(["001", "004", "077-bis-35-a", "1.1", "1-cff-n"]);
  for (const [pedido, clave] of [["4", "004"], ["4o", "004"], ["004", "004"], ["Art. 77 Bis 35-A", "077-bis-35-a"], ["Regla 1.1", "1.1"], ["Criterio 1/CFF/N", "1-cff-n"]]) {
    assert.equal(resolverClave(m, pedido), clave, pedido);
  }
  assert.equal(resolverClave(m, "5"), null);
});

test("texto: palabras sin acentos y listas de ids comprimidas", () => {
  assert.deepEqual(palabras("Matrimonio IGUALITARIO, año 2026"), ["matrimonio", "igualitario", "ano", "2026"]);
  const ids = [3, 4, 40, 1000, 99999];
  assert.deepEqual(decodificar(codificar(ids)), ids);
});

test("corpus: el texto completo y el índice se sirven tal cual; el Worker usa los trozos", () => {
  const archivos = archivosDocumento(CPEUM);
  assert.match(archivos.get("ley/cpeum.md"), /^---\ndocumento: "cpeum"[\s\S]*---\n\n# Artículo 1o\.[\s\S]*fijará anualmente\.\n$/);
  const indice = JSON.parse(archivos.get("ley/cpeum.json"));
  assert.equal(indice.articulos.length, 3);
  assert.equal(indice.articulos[0].texto, undefined);
  const minimo = JSON.parse(archivos.get("ley/_/cpeum/i.json"));
  assert.deepEqual(minimo.claves, ["001", "004", "077-bis-35-a"]);
  assert.deepEqual(minimo.trozo, [0, 0, 0]);
});

test("/ley: un artículo, con su frontmatter y sin redirigir", async () => {
  const r = await pedir("/ley/CPEUM/4o", md);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("Content-Type"), /text\/markdown/);
  assert.equal(r.headers.get("Link"), '<https://constitucion.app/ley/cpeum/004>; rel="canonical"');
  const t = await r.text();
  assert.match(t, /^---\ndocumento: "cpeum"/);
  assert.match(t, /version: "a{40}"/);
  assert.match(t, /permanente: "https:\/\/constitucion.app\/ley\/cpeum\/004@a{12}"/);
  assert.match(t, /---\n\n# Artículo 4o\.\n\nLa mujer y el hombre son iguales ante la ley\.\n$/);
  const h = await pedir("/ley/cpeum/1", { headers: { Accept: "text/html,*/*" } });
  assert.match(h.headers.get("Content-Type"), /text\/plain/);
});

test("/ley: índice, JSON, historia, versión, estados y lo que no existe", async () => {
  const i = await (await pedir("/ley/cpeum", md)).text();
  assert.match(i, /## Título Primero \/ Capítulo I\n\n- \[Artículo 1o\.\]\(https:\/\/constitucion.app\/ley\/cpeum\/001\)/);
  const j = await (await pedir("/ley/cpeum/77%20bis%2035%20a.json")).json();
  assert.equal(j.clave, "077-bis-35-a");
  assert.match(j.texto, /salario mínimo/);
  assert.match(await (await pedir("/ley/cpeum/4/historia", md)).text(), /# Artículo 4o: historia[\s\S]*2026-11-15 · Reforma \(DOF 2026-10-07\)/);
  const v = await pedir("/ley/cpeum/4@bbbbbbb");
  assert.equal(v.status, 302);
  assert.equal(v.headers.get("Location"), `https://raw.githubusercontent.com/OpenCodice/constitucion-mexicana/${SHA_ALTA}/articulos/004.md`);
  assert.equal((await pedir("/ley/cpeum/4@cccccccc")).status, 404);
  assert.match(await (await pedir("/ley/jalisco/constitucion/1", md)).text(), /documento: "jalisco\/constitucion"/);
  assert.match(await (await pedir("/ley/jalisco", md)).text(), /^# Leyes de Jalisco/);
  // Por sigla, el texto completo redirige al archivo estático.
  assert.equal((await pedir("/ley/CPEUM.md")).headers.get("Location"), "https://constitucion.app/ley/cpeum.md");
  const a = await pedir("/ley/cpeum/999", md);
  assert.equal(a.status, 404);
  assert.match(await a.text(), /no tiene un artículo `999`/);
  assert.equal((await pedir("/ley/nada", md)).status, 404);
});

test("reformas según las notas: las fechas de cada artículo en el índice y en su historia", async () => {
  const i = await (await pedir("/ley/cpeum", md)).text();
  assert.match(i, /## Artículos con más reformas según las notas de su texto\n\nArtículo 4o \(2\)\./);
  assert.match(i, /\[Artículo 4o\.\]\(https:\/\/constitucion.app\/ley\/cpeum\/004\) · 2 reformas según sus notas, la última 2019-06-06/);
  assert.deepEqual((await api("indice_documento?documento=cpeum")).articulos.map((a) => a.reformas_segun_notas.length), [0, 2, 0]);
  const h = await api("historia_articulo?documento=cpeum&articulo=4");
  assert.deepEqual(h.reformas_segun_notas, ["1974-12-31", "2019-06-06"]);
  assert.match(await (await pedir("/ley/cpeum/4/historia", md)).text(), /anotan 2 fechas de reforma: 1974-12-31, 2019-06-06/);
});

test("buscar: literal en leyes y Congreso, con palabras comunes ignoradas", async () => {
  const r = await api("buscar?texto=Matrimonio");
  assert.equal(r.articulos_con_coincidencias, 1);
  assert.equal(r.leyes[0].documento, "jalisco/constitucion");
  assert.match(r.leyes[0].articulos[0].fragmento, /El matrimonio es la unión/);
  assert.equal(r.congreso[0].tipo, "iniciativa");
  assert.equal(r.congreso[0].ejemplos[0].titulo, INICIATIVA.titulo);
  const solo = await api("buscar?texto=matrimonio&tipos=ley");
  assert.equal(solo.congreso.length, 0);
  const doc = await api("buscar?texto=salario%20minimo&documento=CPEUM");
  assert.deepEqual(doc.leyes.map((l) => l.articulos.map((a) => a.clave)), [["077-bis-35-a"]]);
  const nada = await api("buscar?texto=inexistente");
  assert.deepEqual(nada.sin_resultados_para, ["inexistente"]);
  assert.equal((await pedir("/api/buscar")).status, 400);
});

test("votaciones: las más divididas, agrupadas por asunto, y filtros", async () => {
  const r = await api("votaciones?orden=division");
  assert.deepEqual(r.votaciones.map((v) => [v.id, v.otras_del_asunto]), [["sil-1-2", 1], ["sil-2-1", 0]]);
  const sinAgrupar = await api("votaciones?orden=division&agrupar=false");
  assert.equal(sinAgrupar.total, 3);
  assert.deepEqual((await api("votaciones?en_lo_general=true&documento=cpeum")).votaciones.map((v) => v.id), ["sil-1-1"]);
  assert.deepEqual((await api("votaciones?grupo_en_contra=Partido%20Accion%20Nacional")).votaciones.map((v) => v.id), ["sil-1-1"]);
  assert.deepEqual((await api("votaciones?camara=senado")).votaciones.map((v) => v.id), ["sil-2-1"]);
  // La memoria del isolate no se modifica entre peticiones.
  assert.deepEqual((await api("votaciones?orden=division")).votaciones.map((v) => v.otras_del_asunto), [1, 0]);
});

test("legisladores: los más ausentes, en funciones por omisión, grupo por sigla", async () => {
  const r = await api("legisladores?orden=ausencia");
  assert.deepEqual(r.legisladores.map((l) => l.id), ["ana", "beto"]);
  assert.deepEqual(r.por_grupo, { Morena: 1, "Partido Acción Nacional": 1 });
  assert.deepEqual((await api("legisladores?grupo=PAN")).legisladores.map((l) => l.id), ["beto"]);
  const todos = await api("legisladores?en_funciones=false&limite=1");
  assert.equal(todos.legisladores.length, 1);
  assert.equal(todos.cuentas_por_grupo.reduce((s, c) => s + c.legisladores, 0), todos.total);
  for (const c of todos.cuentas_por_grupo) assert.equal(c.a_favor + c.en_contra + c.abstenciones + c.ausencias + c.sin_votar, c.votaciones);
  assert.deepEqual((await api("legisladores?en_funciones=false&orden=ausencias&minimo_votaciones=0")).legisladores.map((l) => l.id), ["ana", "beto", "caro"]);
  assert.match(await (await pedir("/api/legisladores?orden=ausencia", md)).text(), /\*\*Ana Pérez\*\*[\s\S]*200 ausencias \(66\.7 %\)/);
});

test("detalle_cambio: la última reforma con su página en Markdown", async () => {
  const r = await api("detalle_cambio?documento=cpeum");
  assert.equal(r.sha, SHA_REFORMA);
  assert.match(r.markdown, /## Proceso legislativo/);
  const e = await pedir("/api/detalle_cambio?documento=jalisco/constitucion&cambio=cccccccc");
  assert.equal(e.status, 404);
});

test("leyes de un asunto: el nombre completo tras un verbo de reforma, y el más largo si se enciman", () => {
  const nombradas = buscadorDeLeyes(
    new Map([
      ["cpeum", "Constitución Política de los Estados Unidos Mexicanos"],
      ["lamp", "Ley de Amparo, Reglamentaria de los artículos 103 y 107 de la Constitución Política de los Estados Unidos Mexicanos"],
      ["lgs", "Ley General de Salud"],
      ["ladua", "Ley Aduanera"],
      ["jalisco/constitucion", "Constitución Política del Estado de Jalisco"],
    ]),
  );
  assert.deepEqual(nombradas("Que reforma el artículo 19 de la Constitución Política de los Estados Unidos Mexicanos, en materia de prisión preventiva."), ["cpeum"]);
  assert.deepEqual(nombradas("Que reforma la Ley de Amparo, Reglamentaria de los artículos 103 y 107 de la Constitución Política de los Estados Unidos Mexicanos, y la LEY ADUANERA."), ["lamp", "ladua"]);
  // Reglamentaria de un artículo: nombra a la Constitución sin reformarla.
  assert.deepEqual(nombradas("Que expide la Ley General de Aguas, Reglamentaria del artículo 4o. de la Constitución Política de los Estados Unidos Mexicanos."), []);
  // Sin verbo de reforma antes, es una mención.
  assert.deepEqual(nombradas("Renuncia para los efectos del artículo 98 de la Constitución Política de los Estados Unidos Mexicanos."), []);
  // El principio del nombre de otra ley.
  assert.deepEqual(nombradas("Que expide la Ley General de Salud Mental y reforma la Ley General de Salud."), ["lgs"]);
  const filas = resumenVotaciones(MODELO, new Map([["cpeum", "Constitución Política de los Estados Unidos Mexicanos"]]));
  assert.deepEqual(filas.find((v) => v.id === "sil-1-1").leyes, [{ documento: "cpeum", nombre: "Constitución Política de los Estados Unidos Mexicanos", url: "https://constitucion.app/ley/cpeum", origen: "asunto" }]);
});

test("votaciones: sin conteo por grupo de la fuente, se cuenta de los votos con nombre", () => {
  const m = modeloCongreso({
    organizaciones: [{ id: "camara-de-senadores", name: "Cámara de Senadores" }, { id: "partido-pan", name: "Partido Acción Nacional" }],
    personas: [], mandatos: [], expedientes: [], decretos: [],
    votaciones: [
      { id: "sil-9-1", organization_id: "camara-de-senadores", start_date: "2026-10-01", motion: { text: "Aprobado" }, counts: [], votos_publicados: true,
        votes: [{ voter_id: "a", option: "yes", group_id: "partido-pan", grupo_fuente: "PAN" }, { voter_id: "b", option: "no", group_id: "partido-pan", grupo_fuente: "PAN" }, { voter_id: "c", option: "absent", grupo_fuente: "SG" }],
        votos_faltantes: [{ grupo: "PAN", option: "no", value: 2 }] },
      { id: "sil-9-2", organization_id: "camara-de-senadores", start_date: "2026-10-01", motion: { text: "Aprobado" }, counts: [],
        group_results: [{ grupo: "PAN", yes: 1, no: 0, abstain: 0, absent: 0 }] },
      { id: "sil-9-3", organization_id: "camara-de-senadores", start_date: "2026-10-01", motion: { text: "Aprobado" }, counts: [], votes: [] },
    ],
  });
  const filas = new Map(resumenVotaciones(m).map((v) => [v.id, v]));
  assert.deepEqual(filas.get("sil-9-1").por_grupo, [
    { grupo: "Partido Acción Nacional", a_favor: 1, en_contra: 3, abstenciones: 0, ausentes: 0 },
    { grupo: "SG", a_favor: 0, en_contra: 0, abstenciones: 0, ausentes: 1 },
  ]);
  assert.equal(filas.get("sil-9-1").por_grupo_origen, "votos_con_nombre");
  assert.deepEqual([filas.get("sil-9-2").por_grupo[0].grupo, filas.get("sil-9-2").por_grupo_origen], ["PAN", "fuente"]);
  assert.deepEqual([filas.get("sil-9-3").por_grupo, filas.get("sil-9-3").por_grupo_origen], [[], null]);
});

test("legisladores: una votación con dos fuentes cuenta una vez, en la ficha y en la API", () => {
  const votos = [{ voter_id: "a", option: "absent" }, { voter_id: "b", option: "yes" }];
  const m = modeloCongreso({
    organizaciones: [{ id: "camara-de-diputados", name: "Cámara de Diputados" }],
    personas: [{ id: "a", name: "Ana" }, { id: "b", name: "Beto" }],
    mandatos: [{ id: "m-a", person_id: "a", organization_id: "camara-de-diputados", estatus: "Activo(a)" }, { id: "m-b", person_id: "b", organization_id: "camara-de-diputados", estatus: "Activo(a)" }],
    expedientes: [], decretos: [],
    votaciones: [
      { id: "sil-7-1", organization_id: "camara-de-diputados", start_date: "2026-11-09", votos_publicados: true, votes: votos },
      { id: "gaceta-7-1", votacion_sil: "sil-7-1", organization_id: "camara-de-diputados", start_date: "2026-11-09", votos_publicados: true, votes: votos },
      { id: "sil-7-2", organization_id: "camara-de-diputados", start_date: "2026-11-10", votes: [] },
      { id: "gaceta-7-2", votacion_sil: "sil-7-2", organization_id: "camara-de-diputados", start_date: "2026-11-10", votos_publicados: true, votes: [{ voter_id: "a", option: "yes" }] },
    ],
  });
  m.asuntosPorPersona = new Map();
  const deLaFicha = m.votosPorPersona.get("a");
  assert.deepEqual(deLaFicha.map((x) => [x.votacion.id, x.fuente.id, x.voto.option]), [["sil-7-2", "gaceta-7-2", "yes"], ["sil-7-1", "sil-7-1", "absent"]]);
  const deLaApi = resumenLegisladores(m).find((l) => l.id === "a");
  assert.deepEqual([deLaApi.votaciones, deLaApi.ausencias, deLaApi.a_favor], [deLaFicha.length, 1, 1]);
});

test("cobertura: una consulta sin resultados dice hasta dónde llegan los datos", async () => {
  const b = await api("buscar?texto=zzzinexistente");
  assert.deepEqual([b.leyes.length, b.congreso.length], [0, 0]);
  assert.ok(b.cobertura.leyes.documentos > 0);
  assert.match(b.cobertura.congreso.votacion.desde, /^\d{4}-\d\d-\d\d$/);
  assert.match(await (await pedir("/api/buscar?texto=zzzinexistente", md)).text(), /Sin resultados\.\n\nCobertura: \d+ documentos[\s\S]*no hay datos de los congresos de los estados/);
  const v = await api("votaciones?desde=1990-01-01&hasta=1990-12-31");
  assert.deepEqual([v.total, v.cobertura.votaciones, v.cobertura.desde, v.cobertura.hasta], [0, 3, "2026-03-01", "2026-09-22"]);
  assert.match(await (await pedir("/api/votaciones?hasta=1990-12-31", md)).text(), /Ninguna votación coincide\. Cobertura: 3 votaciones nominales del 2026-03-01 al 2026-09-22/);
});

test("en lo general: no lo es la votación de los artículos reservados", () => {
  assert.equal(enLoGeneral("Aprobado en lo general y en lo particular de los artículos no reservados"), true);
  assert.equal(enLoGeneral("Aprobado en lo general y en lo particular de los artículos reservados 8, 11 y 12"), false);
  assert.equal(enLoGeneral("Aprobado en lo particular"), false);
});

test("votaciones: por documento solo las de sus leyes, y por páginas", async () => {
  // «Reforma constitucional…» no es de la Constitución de Jalisco aunque el asunto se le parezca.
  assert.equal((await api("votaciones?documento=jalisco/constitucion")).total, 0);
  const p2 = await api("votaciones?agrupar=false&limite=2&pagina=2");
  assert.deepEqual([p2.total, p2.pagina, p2.paginas, p2.votaciones.map((v) => v.id)], [3, 2, 2, ["sil-2-1"]]);
  assert.match(await (await pedir("/api/votaciones?agrupar=false&limite=2", md)).text(), /`sil-1-1`[\s\S]*\(`cpeum`\)[\s\S]*página 1 de 2; la siguiente, con `pagina`: 2/);
});

test("votaciones_por_ley: divididas por ley, con el periodo y lo que queda sin ley", async () => {
  const r = await api("votaciones_por_ley");
  assert.deepEqual(r.leyes.map((l) => [l.documento, l.votaciones, l.divididas, l.mas_dividida.id]), [["cpeum", 1, 1, "sil-1-1"]]);
  assert.deepEqual([r.votaciones_contadas, r.sin_ley, r.periodo], [3, { votaciones: 2, divididas: 1 }, { desde: "2026-03-01", hasta: "2026-09-22" }]);
  assert.equal((await api("votaciones_por_ley?division_minima=0.3")).leyes[0].divididas, 0);
  assert.equal((await pedir("/api/votaciones_por_ley?division_minima=0.9")).status, 400);
});

test("votacion: el voto de cada legislador, por sentido y grupo", async () => {
  const r = await api("votacion?id=sil-1-1");
  assert.deepEqual(r.votos.map((x) => [x.id, x.sentido, x.grupo]), [["ana", "a_favor", "Morena"], ["beto", "en_contra", "PAN"], ["caro", "a_favor", "Morena"]]);
  assert.deepEqual(r.sin_nombre, [{ grupo: "PAN", sentido: "en_contra", votos: 1 }]);
  assert.deepEqual((await api("votacion?id=sil-1-1&sentido=en_contra")).votos.map((x) => x.nombre), ["Beto Ruiz"]);
  assert.deepEqual((await api("votacion?id=sil-1-1&grupo=morena")).votos.length, 2);
  assert.match(await (await pedir("/api/votacion?id=sil-1-1", md)).text(), /### A favor: 2\n\n- Morena \(2\): Ana Pérez; Caro Gil[\s\S]*### En contra: 1/);
  assert.match(await (await pedir("/api/votacion?id=sil-2-1", md)).text(), /no publica el voto de cada legislador/);
  assert.equal((await pedir("/api/votacion?id=nada")).status, 404);
});

test("votos_legislador: sus votaciones con su voto, por id o por nombre", async () => {
  const r = await api("votos_legislador?legislador=beto%20ruiz");
  assert.deepEqual(r.votaciones.map((v) => [v.id, v.voto]), [["sil-1-1", "en_contra"], ["sil-1-2", "en_contra"]]);
  assert.equal(r.cuentas.en_contra, 2);
  assert.deepEqual((await api("votos_legislador?legislador=ana&sentido=ausente")).votaciones.map((v) => v.id), ["sil-1-2"]);
  assert.deepEqual((await api("votos_legislador?legislador=ana&documento=cpeum")).votaciones.map((v) => v.id), ["sil-1-1"]);
  const varios = await pedir("/api/votos_legislador?legislador=a");
  assert.equal(varios.status, 400);
  assert.match((await varios.json()).error, /coincide con 2 personas/);
});

test("asuntos: por autor, ley, texto, desenlace y fechas, sin leer todas las fichas", async () => {
  const r = await api("asuntos");
  assert.deepEqual([r.total, r.asuntos.map((a) => a.id), r.periodo], [3, ["sil-7", "sil-5", "sil-3"], { desde: "2026-02-01", hasta: "2026-10-20", en_total: 3 }]);
  assert.deepEqual((await api("asuntos?autor=beto")).asuntos.map((a) => a.id), ["sil-7", "sil-3"]);
  assert.deepEqual((await api("asuntos?autor=Beto%20Ruiz&documento=CPEUM")).asuntos.map((a) => a.id), ["sil-7"]);
  assert.deepEqual((await api("asuntos?texto=nacionalidad&desde=2026-10-01")).asuntos.map((a) => a.id), ["sil-7"]);
  assert.deepEqual((await api("asuntos?partido=PAN&resultado=pendiente")).asuntos.map((a) => a.id), ["sil-3"]);
  assert.deepEqual((await api("asuntos?hasta=2026-09-30&limite=1&pagina=2")).asuntos.map((a) => a.id), ["sil-3"]);
  // El nombre de un autor ya no es texto de la búsqueda.
  assert.equal((await api("buscar?texto=alma")).congreso.length, 0);
});

test("cambios_recientes: todos los tipos y desde cuándo hay registro", async () => {
  const r = await api("cambios_recientes?documento=cpeum&tipo=todos");
  assert.deepEqual(r.cambios.map((c) => c.tipo), ["reforma", "alta"]);
  assert.deepEqual(r.registro, { desde: "2026-06-09", version_del_alta: "2026-06-02", reformas: 1, articulos_con_mas_reformas: [{ articulo: "004", reformas: 1 }] });
  assert.match(await (await pedir("/api/cambios_recientes?documento=cpeum", md)).text(), /se registra desde su alta, el 2026-06-09[\s\S]*1 reforma registrada desde entonces/);
});

const rpc = async (cuerpo) => {
  const r = await pedir("/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(cuerpo) });
  return { status: r.status, json: r.status === 202 ? null : await r.json() };
};
const llamar = async (name, args) => (await rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } })).json.result;

test("mcp: initialize, notificaciones, lista de herramientas y lotes", async () => {
  const { json } = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "1" } } });
  assert.equal(json.result.protocolVersion, "2025-06-18");
  assert.match(json.result.instructions, /orden «division»/);
  assert.equal((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const lista = (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json.result.tools;
  assert.deepEqual(lista.map((h) => h.name), HERRAMIENTAS.map((h) => h.name));
  assert.ok(lista.every((h) => h.annotations.readOnlyHint && h.inputSchema.type === "object" && h.inputSchema.properties.formato));
  assert.equal((await rpc({ jsonrpc: "2.0", id: 3, method: "otra/cosa" })).json.error.code, -32601);
  const lote = await rpc([{ jsonrpc: "2.0", id: 4, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }]);
  assert.deepEqual(lote.json, [{ jsonrpc: "2.0", id: 4, result: {} }]);
});

test("mcp: las herramientas devuelven Markdown y los errores con isError", async () => {
  const leer = await llamar("leer_articulo", { documento: "CPEUM", articulos: ["4o", "99"] });
  assert.ok(!leer.isError);
  assert.match(leer.content[0].text, /La mujer y el hombre son iguales[\s\S]*no tiene un artículo «99»/);
  assert.match((await llamar("buscar_documentos", { entidad: "Jalisco" })).content[0].text, /^1 documento\.[\s\S]*jalisco\/constitucion/);
  assert.match((await llamar("buscar", { texto: "matrimonio igualitario" })).content[0].text, /## Iniciativas: 1[\s\S]*Alma Vega \(Morena\)/);
  assert.match((await llamar("votaciones", { orden: "division" })).content[0].text, /y otra votación de este asunto/);
  assert.match((await llamar("cambios_recientes", { documento: "cpeum" })).content[0].text, /modifica 004/);
  assert.equal(JSON.parse((await llamar("votacion", { id: "sil-1-1", sentido: "en_contra", formato: "json" })).content[0].text).votos[0].id, "beto");
  const error = await llamar("indice_documento", { documento: "nada" });
  assert.equal(error.isError, true);
  assert.match(error.content[0].text, /buscar_documentos/);
  assert.equal((await llamar("leer_articulo", { documento: "cpeum" })).isError, true);
});

test("reformas_por_anio: las fechas de reforma de las notas, por año", async () => {
  const r = await api("reformas_por_anio?documento=cpeum");
  assert.deepEqual(r.anios, [{ anio: 1974, fechas: 1, articulos: 1 }, { anio: 2019, fechas: 1, articulos: 1 }]);
  assert.equal(r.fechas, 2);
  assert.match((await llamar("reformas_por_anio", { documento: "cpeum" })).content[0].text, /- 2019: 1 fecha, 1 artículo/);
  assert.match((await llamar("reformas_por_anio", { documento: "jalisco/constitucion" })).content[0].text, /no anotan ninguna fecha/);
});

test("mcp: la gráfica solo va a quien declara que muestra vistas", async () => {
  const mcp = async (cuerpo, sesion) => {
    const r = await pedir("/mcp", { method: "POST", headers: { "Content-Type": "application/json", ...(sesion ? { "Mcp-Session-Id": sesion } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...cuerpo }) });
    return { sesion: r.headers.get("Mcp-Session-Id"), ...(await r.json()) };
  };
  const iniciar = (capabilities) => mcp({ method: "initialize", params: { protocolVersion: "2025-06-18", capabilities, clientInfo: { name: "prueba", version: "1" } } });
  const votacion = { method: "tools/call", params: { name: "votacion", arguments: { id: "sil-1-1" } } };

  assert.equal((await iniciar({})).sesion, null);
  assert.equal((await mcp(votacion)).result.structuredContent, undefined);

  const { sesion } = await iniciar({ extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } });
  assert.ok(sesion);
  const lista = (await mcp({ method: "tools/list" }, sesion)).result.tools;
  assert.deepEqual(lista.filter((h) => h._meta).map((h) => [h.name, h._meta.ui.resourceUri]), HERRAMIENTAS.filter((h) => h.grafica).map((h) => [h.name, "ui://opencodice/grafica"]));
  const r = (await mcp(votacion, sesion)).result;
  assert.match(r.content[0].text, /^# Votación `sil-1-1`/);
  assert.deepEqual(r.structuredContent.grafica.series.map((x) => x.clave), ["a_favor", "en_contra", "ausentes"]);
  assert.deepEqual(r.structuredContent.grafica.filas, [{ etiqueta: "Morena", valores: [240, 0, 13] }, { etiqueta: "PAN", valores: [0, 70, 2] }]);
  assert.equal((await mcp({ method: "tools/call", params: { name: "votacion", arguments: { id: "sil-1-1", formato: "json" } } }, sesion)).result.structuredContent, undefined);
  // Sin cuentas por grupo, una sola barra con las totales.
  assert.deepEqual((await mcp({ method: "tools/call", params: { name: "votacion", arguments: { id: "sil-2-1" } } }, sesion)).result.structuredContent.grafica.filas, [{ etiqueta: "Total", valores: [120, 8] }]);
  const porLey = (await mcp({ method: "tools/call", params: { name: "votaciones_por_ley", arguments: {} } }, sesion)).result.structuredContent.grafica;
  assert.deepEqual(porLey.filas.map((f) => f.valores), [[1, 0]]);
  const porAnio = (await mcp({ method: "tools/call", params: { name: "reformas_por_anio", arguments: { documento: "cpeum" } } }, sesion)).result.structuredContent.grafica;
  assert.equal(porAnio.tipo, "columnas");
  assert.equal(porAnio.filas.length, 2019 - 1974 + 1);
  assert.deepEqual(porAnio.filas.at(-1), { etiqueta: "2019", valores: [1], detalle: "1 artículo" });
  assert.equal((await mcp({ method: "tools/call", params: { name: "reformas_por_anio", arguments: { documento: "jalisco/constitucion" } } }, sesion)).result.structuredContent, undefined);

  assert.deepEqual((await mcp({ method: "resources/list" })).result.resources.map((x) => x.uri), ["ui://opencodice/grafica"]);
  const vista = (await mcp({ method: "resources/read", params: { uri: "ui://opencodice/grafica" } })).result.contents[0];
  assert.equal(vista.mimeType, "text/html;profile=mcp-app");
  assert.match(vista.text, /^<!doctype html>[\s\S]*ui\/notifications\/tool-result/);
  // La vista no carga nada de fuera: el iframe del cliente no lo permite.
  assert.doesNotMatch(vista.text, /(src|href)=["']https?:|@import|url\(/);
  assert.equal((await mcp({ method: "resources/read", params: { uri: "ui://otra" } })).error.code, -32002);
});

test("api: índice, OpenAPI de las mismas herramientas y Markdown por Accept", async () => {
  const i = await api("");
  assert.deepEqual(i.herramientas.map((h) => h.nombre), HERRAMIENTAS.map((h) => h.name));
  assert.equal(i.herramientas.find((h) => h.nombre === "legisladores").parametros.camara, "Uno de: diputados, senado.");
  const o = await (await pedir("/openapi.json")).json();
  assert.equal(o.openapi, "3.1.0");
  assert.deepEqual(Object.keys(o.paths), HERRAMIENTAS.map((h) => `/api/${h.name}`));
  assert.ok(o.paths["/api/buscar"].get.parameters.find((p) => p.name === "texto").required);
  const post = await pedir("/api/leer_articulo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documento: "cpeum", articulos: ["1"] }) });
  assert.equal((await post.json()).articulos[0].clave, "001");
  assert.equal((await pedir("/api/nada")).status, 404);
});

test("mcp: GET explica cómo conectarse; un cliente que pide SSE recibe 405", async () => {
  assert.equal((await pedir("/mcp")).status, 200);
  assert.equal((await pedir("/mcp", { headers: { Accept: "text/event-stream" } })).status, 405);
});

test("negociación: Markdown para quien lo prefiere, HTML para los demás", async () => {
  assert.equal(prefiereMarkdown("text/markdown"), true);
  assert.equal(prefiereMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefiereMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"), false);
  assert.equal(prefiereMarkdown("text/html;q=1, text/markdown;q=0.5"), false);
  // Sin preferencia en el Accept decide el cliente: Markdown en la terminal,
  // HTML para lo demás (un robot de vistas previas necesita las etiquetas).
  assert.equal(prefiereMarkdown("*/*", "curl/8.7.1"), true);
  assert.equal(prefiereMarkdown(null, "python-requests/2.32"), true);
  assert.equal(prefiereMarkdown("*/*", "Slackbot-LinkExpanding 1.0"), false);
  assert.equal(prefiereMarkdown("*/*", ""), false);
  assert.equal(prefiereMarkdown("text/html", "curl/8.7.1"), false);
  assert.equal(await (await pedir("/", { headers: { Accept: "*/*", "User-Agent": "curl/8.7.1" } })).text(), "# OpenCodice\n");
  assert.match(await (await pedir("/bitacora/cpeum/aaaaaaaaaaaa", md)).text(), /^# Reforma/);
  assert.equal(await (await pedir("/", md)).text(), "# OpenCodice\n");
  const html = await pedir("/bitacora/cpeum/aaaaaaaaaaaa", { headers: { Accept: "text/html" } });
  assert.match(await html.text(), /<title>Reforma/);
  assert.match(html.headers.get("Vary"), /Accept/);
  assert.match(await (await pedir("/leyes", md)).text(), /^# OpenCodice: las leyes publicadas/);
});

test("diferenciaTexto: párrafos quitados y puestos con contexto", () => {
  const antes = "# Artículo 1.\n\nUno.\n\nDos.\n\nTres.\n\nCuatro.\n\nCinco.";
  const despues = "# Artículo 1.\n\nUno.\n\nDos y medio.\n\nTres.\n\nCuatro.\n\nCinco.";
  assert.equal(diferenciaTexto(antes, despues), "@@ 1 párrafo sin cambios @@\n  Uno.\n- Dos.\n+ Dos y medio.\n  Tres.\n@@ 2 párrafos sin cambios @@");
});

test("sin OAuth: el descubrimiento responde 404, no redirige", async () => {
  for (const ruta of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/register"]) {
    const r = await pedir(ruta);
    assert.equal(r.status, 404, ruta);
  }
});

test("un artículo a una fecha: versiones anteriores al alta, lo vigente y lo que no se conserva", async () => {
  const en = async (ruta) => (await pedir(`/ley/cpeum/${ruta}.json`)).json();
  const de2015 = await en("4@2015-01-01");
  assert.equal(de2015.origen, "historico");
  assert.equal(de2015.version, "2011-06-10");
  assert.match(de2015.texto, /El varón y la mujer/);
  assert.equal((await en("4o@2019-06-06")).texto_desde, "2019-06-06", "el día de la publicación ya rige esa versión");
  assert.match((await en("4@2026-01-01")).texto, /Texto de 2019/, "entre la última versión anterior y el alta rige la última");

  const primero = await en("1@2012-12-31");
  assert.equal(primero.origen, "historico");
  assert.match(primero.texto, /derechos humanos/, "el texto que no cambió es el vigente, sin repetirlo en el despliegue");

  const retirado = await en("130 bis@2012-01-01");
  assert.match(retirado.texto, /después se retiró/, "un artículo que ya no está en el texto vigente");
  assert.equal((await pedir("/ley/cpeum/130-bis@2020-01-01", md)).status, 404);
  assert.equal((await pedir("/ley/cpeum/77-bis-35-a@2015-01-01", md)).status, 404, "aún no existía");
  const antes = await pedir("/ley/cpeum/4@2001-01-01", md);
  assert.equal(antes.status, 404);
  assert.match(await antes.text(), /más antigua que se conserva[\s\S]*2011-06-10/);

  const hoy = await en("1@2026-12-01");
  assert.equal(hoy.origen, "vigente");
  assert.equal(hoy.version, "2026-10-07");
  const entre = await en("4@2026-07-01");
  assert.equal(entre.origen, "commit", "lo reformó una reforma registrada después de esa fecha");
  assert.equal(entre.commit, SHA_ALTA);
  assert.equal((await pedir("/ley/cpeum/4@2026-07-01", md)).status, 302);
  assert.equal((await pedir("/ley/jalisco/constitucion/1@2015-01-01", md)).status, 404, "sin versiones anteriores");

  const texto = await (await pedir("/ley/cpeum/4@2015-01-01", md)).text();
  assert.match(texto, /^---\n[\s\S]*origen: "historico"[\s\S]*version: "2011-06-10"[\s\S]*---\n\n# Artículo 4o\./);
});

test("API: leer_articulo con fecha, historia con versiones anteriores y el detalle de una versión", async () => {
  const r = await api("leer_articulo?documento=cpeum&articulos=4,77-bis-35-a&fecha=2015-01-01");
  assert.equal(r.articulos[0].version, "2011-06-10");
  assert.match(r.articulos[1].error, /no está en la versión/);
  assert.equal((await pedir("/api/leer_articulo?documento=cpeum&articulos=4&fecha=ayer")).status, 400);
  const h = await api("historia_articulo?documento=cpeum&articulo=4");
  assert.deepEqual(h.versiones_anteriores.map((v) => v.publicacion), ["2019-06-06", "2011-06-10"]);
  assert.equal(h.versiones_anteriores[0].texto_en_esa_version, "https://constitucion.app/ley/cpeum/004@2019-06-06");
  assert.match(await (await pedir("/ley/cpeum/4/historia", md)).text(), /## Versiones anteriores a su alta[\s\S]*2011-06-10/);
  assert.match((await api("detalle_cambio?documento=cpeum&cambio=2019-06-06")).markdown, /Versión del 6 de junio de 2019/);
});

test("tema: una sola respuesta con lo vigente, los asuntos, las votaciones y quién los presentó", async () => {
  const r = await api("tema?texto=matrimonio");
  assert.equal(r.vigente.articulos, 1);
  assert.equal(r.vigente.leyes[0].documento, "jalisco/constitucion");
  const ini = r.asuntos.find((a) => a.tipo === "iniciativa");
  assert.equal(ini.total, 1);
  assert.deepEqual(ini.por_resultado, { pendiente: 1 });
  assert.equal(ini.ejemplos[0].titulo, INICIATIVA.titulo);
  assert.match(r.metodo, /todas las palabras/);
  assert.ok(r.cobertura.leyes.documentos > 0);

  // Los asuntos se atribuyen a la ley que nombran y a su autor con registro.
  const n = await api("tema?texto=nacionalidad");
  assert.equal(n.por_ley[0].documento, "cpeum");
  assert.equal(n.por_ley[0].iniciativas, 1);
  assert.deepEqual(n.quienes.map((q) => [q.id, q.iniciativas]), [["beto", 1]]);

  const texto = await (await pedir("/api/tema?texto=matrimonio", md)).text();
  assert.match(texto, /^# Tema: «matrimonio»/);
  assert.match(texto, /## Texto vigente: 1 artículos? en 1 documentos?/);
  assert.match(texto, /## Iniciativas: 1/);
  assert.match(texto, /Cobertura:/);
  assert.equal((await pedir("/api/tema")).status, 400);

  // Para personas: la página base sin consulta, y con ella el resultado en su lugar.
  const base = await (await pedir("/tema")).text();
  assert.match(base, /<form class="tema-form"/);
  assert.match(base, /<!-- resultado -->/);
  const html = await (await pedir("/tema?q=Matrimonio")).text();
  assert.match(html, /name="q" value="Matrimonio"/);
  assert.match(html, /<h2>Texto vigente<\/h2>/);
  assert.match(html, /<h2>Iniciativas<\/h2>/);
  assert.match(html, /<h2>Qué cubre<\/h2>/);
  assert.doesNotMatch(html, /<!-- resultado -->/);
  assert.match(await (await pedir("/tema?q=%3F%3F")).text(), /class="aviso"/);
  assert.match(await (await pedir("/tema?q=matrimonio", md)).text(), /^# Tema: «matrimonio»/);
  assert.match(await (await pedir("/tema?q=%3Cscript%3E")).text(), /value="&lt;script&gt;"/);
});

test("búsqueda: singular y plural cuentan igual, y solo las palabras vacías se ignoran", async () => {
  for (const [a, b] of [["vapeadores", "vapeador"], ["jueces", "juez"], ["bases", "base"], ["leyes", "ley"], ["países", "país"], ["matrimonios", "matrimonio"]]) {
    assert.equal(raiz(palabras(a)[0]), raiz(palabras(b)[0]), `${a} y ${b}`);
  }
  // Una «s» que no es de plural y las palabras cortas quedan como están.
  assert.deepEqual(["crisis", "tres", "mes", "2024"].map(raiz), ["crisis", "tres", "mes", "2024"]);
  assert.ok(VACIAS.has("de") && !VACIAS.has("salud") && !VACIAS.has("nacional"));

  const plural = await api("buscar?texto=matrimonios");
  assert.equal(plural.articulos_con_coincidencias, 1);
  assert.equal(plural.congreso[0].ejemplos[0].titulo, INICIATIVA.titulo);
  const conVacias = await api("buscar?texto=el%20matrimonio%20de");
  assert.deepEqual(conVacias.ignoradas, ["el", "de"]);
  assert.equal(conVacias.articulos_con_coincidencias, 1);
  const r = await pedir("/api/buscar?texto=de%20la");
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /no dicen de qué tema/);
});

test("índice: una palabra muy frecuente va en su propio archivo y se busca igual", () => {
  const unidades = Array.from({ length: 1600 }, (_, i) => ({ buscar: i % 2 ? "salud pública" : "salud y vapeadores" }));
  const { archivos } = indiceBusqueda([{ coleccion: "x", tipo: "ley", nombre: "X", unidades }]);
  const meta = JSON.parse(archivos.get("buscar/meta.json"));
  assert.deepEqual(meta.grandes, ["salud"]);
  assert.equal(decodificar(JSON.parse(archivos.get("buscar/g/salud.json"))).length, 1600);
  // «y» es vacía: no entra al índice.
  assert.ok(![...archivos.values()].some((a) => /"y":/.test(a)));
});

test("asuntos por tema del SIL: una lista cerrada, sin depender de las palabras del título", async () => {
  const r = await api("asuntos?tema=derechos%20humanos");
  assert.equal(r.tema, "Derechos Humanos");
  assert.deepEqual(r.asuntos.map((a) => a.id), ["sil-7"]);
  assert.equal((await api("asuntos?tema=humanos")).total, 1);
  const no = await pedir("/api/asuntos?tema=astronomia");
  assert.equal(no.status, 404);
  assert.match((await no.json()).error, /Los temas: Derechos Humanos\./);
  const t = await api("tema?texto=nacionalidad");
  assert.deepEqual(t.asuntos.find((a) => a.tipo === "iniciativa").por_tema_sil, { "Derechos Humanos": 1 });
});

test("historia completa: el texto de cualquier fecha sale de sus commits, con erratas y sin versiones anteriores", async () => {
  const en = async (ruta) => (await pedir(`/ley/original/${ruta}.json`)).json();
  const de1950 = await en("2@1950-12-31");
  assert.deepEqual([de1950.origen, de1950.version, de1950.commit, de1950.verificacion], ["commit", "1950-12-20", sha("d"), "reconstruido"], "la errata de 1951 también cambió el texto");
  assert.equal((await en("2@1955-06-01")).origen, "vigente");
  assert.equal((await en("2@1930-01-01")).version, "1917-02-05");
  assert.equal((await en("2@1961-01-01")).origen, "vigente");
  assert.equal((await en("1@1917-02-05")).origen, "vigente", "sin cambios posteriores, el vigente es el original");
  assert.equal((await pedir("/ley/original/2@1950-12-31", md)).status, 302);
  const aun = await pedir("/ley/original/3@1955-01-01", md);
  assert.equal(aun.status, 404);
  assert.match(await aun.text(), /aún no existía/);
  const antes = await pedir("/ley/original/2@1900-01-01", md);
  assert.equal(antes.status, 404);
  assert.match(await antes.text(), /empieza con su publicación original, el 1917-02-05/);

  const h = await api("historia_articulo?documento=original&articulo=2");
  assert.deepEqual(h.reformas, ["1950-12-20"]);
  assert.equal(h.historia_completa_desde, "1917-02-05");
  assert.ok(!("reformas_segun_notas" in h) || h.reformas_segun_notas == null);
  const historia = await (await pedir("/ley/original/2/historia", md)).text();
  assert.match(historia, /1951-01-10 · Aclaración \(DOF, del decreto 1, texto reconstruido decreto por decreto\)/);
  assert.match(historia, /historia completa desde su texto original, publicado el 1917-02-05/);
  assert.ok(!/Versiones anteriores a su alta|según las notas|empieza en su alta/.test(historia));

  const indice = await (await pedir("/ley/original", md)).text();
  assert.ok(indice.includes("## Artículos con más reformas\n") && !indice.includes("según las notas de su texto"));
  const porAnio = await (await pedir("/api/reformas_por_anio?documento=original", md)).text();
  assert.match(porAnio, /2 fechas de reforma entre 1950-12-20 y 1960-03-01\. Cuenta las reformas del historial/);
  assert.match(await (await pedir("/api/reformas_por_anio?documento=cpeum", md)).text(), /notas/, "los demás documentos siguen contando sus notas");

  const r = await api("cambios_recientes?documento=original&tipo=erratas");
  assert.deepEqual(r.cambios.map((c) => c.tipo), ["erratas"]);
  assert.equal(r.registro.historia_completa, true);
  assert.equal(r.registro.desde, "1917-02-05");
});
