// Clases de la bitácora con un historial sintético: ajustes iniciales,
// correcciones sin artículos y commits `Tipo: metadatos`.
//   node --test scripts/

import { test } from "node:test";
import assert from "node:assert/strict";
import { REPOS } from "./lib/comun.mjs";
import { modelo, paginasBitacora } from "./bitacora.mjs";
import { modeloCongreso } from "./lib/congreso.mjs";

const SHA = (n) => String(n).padEnd(40, "0");

function commit(n, fecha, tipo, extra = {}) {
  return {
    sha: SHA(n),
    padre: SHA(n - 1),
    fecha,
    titulo: `${tipo} ${n}`,
    documento: "lgs",
    tipo,
    publicaciones: [],
    origen: null,
    medio: "DOF",
    adicionados: [],
    modificados: [],
    derogados: [],
    corregidos: [],
    fuente: "https://www.diputados.gob.mx/LeyesBiblio/pdf/LGS.pdf",
    sha256: "0".repeat(64),
    extractor: "OpenCodice/fiscal-extractor@0000000",
    separacion: null,
    archivos: [],
    textos: {},
    articulosArchivo: [],
    archivosMetadata: [],
    ...extra,
  };
}

const metadata = (...nombres) => nombres.map((n) => ({ estado: "M", ruta: `metadata/lgs/${n}` }));
const texto = (clave) => ({ [clave]: { ruta: `lgs/${clave}.md`, antes: "# Artículo 4o\n\nantes", despues: "# Artículo 4o\n\ndespués" } });

// Del más reciente al más antiguo, como `git log`.
function historial() {
  const lgs = [
    commit(9, "2026-12-20T10:00:00-06:00", "metadatos", { archivosMetadata: metadata("articulos.json", "pasajes.jsonl") }),
    commit(8, "2026-12-01T10:00:00-06:00", "correccion", { corregidos: ["004"], textos: texto("004") }),
    commit(7, "2026-11-20T10:00:00-06:00", "correccion", { archivosMetadata: metadata("reformas.json") }),
    commit(6, "2026-11-12T10:00:00-06:00", "correccion", { corregidos: ["004"], textos: texto("004") }),
    commit(5, "2026-11-11T10:00:00-06:00", "reforma", { publicaciones: ["2026-11-10"], modificados: ["004"], textos: texto("004") }),
    commit(4, "2026-11-10T10:00:00-06:00", "metadatos", { archivosMetadata: metadata("articulos.json") }),
    commit(3, "2026-11-10T09:00:00-06:00", "correccion", { corregidos: ["004"], textos: texto("004") }),
    commit(2, "2026-11-10T08:00:00-06:00", "alta", { publicaciones: ["2026-01-15"] }),
  ];
  const sinAlta = [commit(1, "2026-11-10T07:00:00-06:00", "correccion", { documento: "lfpccs", corregidos: ["001"], textos: texto("001") })];
  const commits = [...lgs, ...sinAlta].map((c, orden) => ({ ...c, repo: REPOS.federales, orden }));
  return {
    [REPOS.federales]: { ok: true, datos: { repo: REPOS.federales, commits, nombres: {}, reformas: {} } },
  };
}

const clase = (m, n) => m.cambios.find((c) => c.sha === SHA(n)).clase;

test("clases: ajustes iniciales, metadatos y correcciones", () => {
  const m = modelo(historial());
  assert.equal(clase(m, 3), "ajuste");
  assert.equal(clase(m, 4), "ajuste", "un commit Tipo: metadatos en la ventana también es ajuste");
  assert.equal(clase(m, 6), "correccion", "después de la primera reforma ya no es ajuste");
  assert.equal(clase(m, 7), "metadatos", "corrección sin artículos corregidos");
  assert.equal(clase(m, 8), "correccion", "fuera de la ventana de 7 días");
  assert.equal(clase(m, 9), "metadatos");
  assert.equal(clase(m, 1), "correccion", "sin commit de alta no hay plegado");
  const alta = m.cambios.find((c) => c.sha === SHA(2));
  assert.deepEqual(
    alta.ajustes.map((c) => c.sha),
    [SHA(3), SHA(4)],
  );
});

test("páginas: listas separadas y cambios.json", async () => {
  const m = modelo(historial());
  const archivos = paginasBitacora(m, "2026-12-21T00:00:00Z", null);
  const correcciones = archivos.get("bitacora/correcciones.html");
  const metadatos = archivos.get("bitacora/metadatos.html");
  const enlace = (n) => `/bitacora/lgs/${SHA(n).slice(0, 12)}`;
  for (const n of [6, 8]) assert.ok(correcciones.includes(enlace(n)));
  for (const n of [3, 4, 7, 9]) assert.ok(!correcciones.includes(enlace(n)));
  for (const n of [7, 9]) assert.ok(metadatos.includes(enlace(n)));
  assert.ok(metadatos.includes("articulos.json, pasajes.jsonl") || metadatos.includes("articulos.json y pasajes.jsonl"));

  const pagAlta = archivos.get(`bitacora/lgs/${SHA(2).slice(0, 12)}.html`);
  assert.ok(pagAlta.includes('id="ajustes"'));
  for (const n of [3, 4]) assert.ok(pagAlta.includes(enlace(n)));

  const historia = archivos.get("bitacora/lgs/index.html");
  assert.ok(historia.includes("2 ajustes iniciales"));

  const pagMetadatos = archivos.get(`bitacora/lgs/${SHA(9).slice(0, 12)}.html`);
  assert.ok(pagMetadatos.includes("metadata/lgs/pasajes.jsonl"));
  assert.ok(!pagMetadatos.includes('id="texto"'), "sin diferencia de artículos");

  const json = JSON.parse(archivos.get("bitacora/cambios.json")).cambios;
  const de = (n) => json.find((c) => c.sha === SHA(n));
  assert.equal(de(3).ajuste_inicial, true);
  assert.equal(de(3).alta, SHA(2));
  assert.equal(de(9).menor, true);
  assert.deepEqual(de(9).archivos_metadata, ["metadata/lgs/articulos.json", "metadata/lgs/pasajes.jsonl"]);
  assert.equal(de(8).menor, false);
  assert.equal(de(8).alta, null);
});

// El histórico de la LGS: su primera versión, una reforma anterior al alta,
// la versión con que se dio de alta y una posterior, más una ley sin alta.
function conHistorico() {
  const version = (n, publicacion, extra = {}) => ({
    ...commit(100 + n, `${publicacion}T12:00:00Z`, "version", {
      publicaciones: [publicacion],
      origen: "portada",
      fuente: "https://web.archive.org/web/2020id_/http://www.diputados.gob.mx/LeyesBiblio/pdf/142.pdf",
      retirados: [],
      ...extra,
    }),
    repo: "historico",
    orden: n,
  });
  const commits = [
    version(4, "2026-06-01", { modificados: ["004"], textos: texto("004") }),
    version(3, "2026-01-15", { modificados: ["004"], textos: texto("004") }),
    version(2, "2021-06-01", { modificados: ["004"], retirados: ["009"], textos: texto("004") }),
    version(1, "2006-06-06", { padre: null, articulosArchivo: [{ estado: "A", ruta: "lgs/004.md" }] }),
    version(5, "2010-01-01", { documento: "otra", padre: null }),
  ];
  return { ...historial(), historico: { ok: true, datos: { repo: "historico", commits } } };
}

test("histórico: solo las versiones anteriores al alta, por su fecha de publicación", () => {
  const m = modelo(conHistorico());
  assert.deepEqual(
    m.versiones.map((v) => `${v.documento} ${v.id}`),
    ["lgs v2021-06-01", "lgs v2006-06-06"],
    "la versión del alta y las posteriores ya están en sus cambios; una ley sin alta no entra",
  );
  assert.equal(m.cambios.length, modelo(historial()).cambios.length, "no cuentan como cambios registrados");
  assert.equal(modelo(historial()).versiones.length, 0);

  const archivos = paginasBitacora(m, "2026-12-21T00:00:00Z", null);
  const historia = archivos.get("bitacora/lgs/index.html");
  assert.ok(historia.includes('id="versiones"') && historia.includes("/bitacora/lgs/v2021-06-01"));
  const pagina = archivos.get("bitacora/lgs/v2021-06-01.html");
  assert.ok(pagina.includes("Versión del 1 de junio de 2021") && pagina.includes('id="texto"'));
  assert.ok(pagina.includes("retira art. 009"));
  assert.ok(pagina.includes(`/bitacora/lgs/${SHA(2).slice(0, 12)}`), "tras la versión más reciente sigue el alta");
  assert.ok(archivos.get("bitacora/lgs/v2006-06-06.html").includes("Primera versión reconstruida, con 1 artículo"));
  assert.ok(archivos.get("bitacora/lgs/v2021-06-01.md").includes('tipo: "version"'));
  assert.ok(!archivos.has("bitacora/lgs/v2026-01-15.html"));

  const json = JSON.parse(archivos.get("bitacora/cambios.json"));
  assert.deepEqual(json.versiones.map((v) => v.publicacion), ["2021-06-01", "2006-06-06"]);
  assert.ok(!json.cambios.some((c) => c.tipo === "version"));
});

test("cronología: cada decreto de la lista de la Cámara, con la página de su fecha si la hay", () => {
  const m = modelo(conHistorico());
  const publicacion = (fecha, archivos) => ({ fecha, archivos: archivos.map(([formato, n]) => ({ formato, url: `https://www.diputados.gob.mx/LeyesBiblio/ref/lgs/${n}` })) });
  const decreto = (numero, fecha, archivos, mas = {}) => ({ numero, fecha, titulo: `DECRETO número ${numero}.`, publicaciones: [publicacion(fecha, archivos)], ...mas });
  const cronologia = [
      {
        documento: "lgs",
        url: "https://www.diputados.gob.mx/LeyesBiblio/ref/lgs.htm",
        original: { titulo: "LEY General de Salud.", fecha: "1984-02-07", publicaciones: [publicacion("1984-02-07", [["imagen", "orig_ima.pdf"]])] },
        decretos: [
          decreto(1, "1987-05-27", [["imagen", "ref01_ima.pdf"]], { escaneado: true }),
          decreto(2, "2021-06-01", [["pdf", "ref02.pdf"], ["word", "ref02.doc"]], { escaneado: false }),
        ],
        otras: [{ fecha: "2010-03-03", titulo: "SENTENCIA de la acción 1/2009.", clase: "Sentencia de la SCJN", publicaciones: [publicacion("2010-03-03", [["pdf", "sent01.pdf"]])] }],
        notas_sin_decreto: ["1999-09-09"],
      },
  ];
  const vacio = { organizaciones: [], personas: [], mandatos: [], expedientes: [], votaciones: [], decretos: [] };
  const archivos = paginasBitacora(m, "2026-12-21T00:00:00Z", { ok: true, ...modeloCongreso({ ...vacio, cronologia }) });
  const historia = archivos.get("bitacora/lgs/index.html");
  const seccion = historia.slice(historia.indexOf('id="cronologia"'));
  assert.ok(seccion.includes("Los 2 decretos que lo han reformado desde su publicación el 7 de febrero de 1984"));
  assert.ok(seccion.includes('<a href="/bitacora/lgs/v2021-06-01">1 de junio de 2021</a>'), "la fecha con versión la enlaza");
  assert.ok(seccion.includes("<span class=\"f\">27 de mayo de 1987</span>"), "sin versión, solo el decreto");
  assert.ok(seccion.includes("ref01_ima.pdf\">imagen del Diario</a>") && seccion.includes("Uno existe solo como imagen"));
  assert.ok(seccion.includes("Sentencia de la SCJN") && seccion.includes("1 publicación más"));
  assert.ok(seccion.includes("9 sept 1999") || seccion.includes("9 sep 1999"), "las notas que la lista no trae se dicen");
  assert.ok(seccion.indexOf("DECRETO número 2.") < seccion.indexOf("SENTENCIA") && seccion.indexOf("SENTENCIA") < seccion.indexOf("DECRETO número 1."));
  assert.ok(!historia.includes('id="anteriores"'), "reemplaza a las fechas sueltas de las notas");
  const md = archivos.get("bitacora/lgs/index.md");
  assert.ok(md.includes("## Todas sus reformas") && md.includes("- 1987-05-27 · decreto 1: DECRETO número 1."));

  const sin = paginasBitacora(modelo(conHistorico()), "2026-12-21T00:00:00Z", null).get("bitacora/lgs/index.html");
  assert.ok(!sin.includes('id="cronologia"'));
});

// Una línea del tiempo: el historial completo de la Constitución, un commit
// por publicación, con la fecha de git en el día del DOF (o en 1970).
function lineaDelTiempo() {
  const art = (k) => ({ [k]: { ruta: `articulos/${k}.md`, antes: `# Artículo ${Number(k)}\n\nantes`, despues: `# Artículo ${Number(k)}\n\ndespués` } });
  const publicado = (n, publicacion, tipo, titulo, extra = {}) =>
    commit(n, publicacion < "1970-01-02" ? "1970-01-02T12:00:00Z" : `${publicacion}T12:00:00Z`, tipo, {
      titulo,
      documento: "cpeum",
      publicaciones: [publicacion],
      fuente: null,
      sha256: null,
      extractor: null,
      verificacion: "reconstruido",
      parrafosSinCotejar: 0,
      transcripcion: "ceyusa/cpeum-decretos@a369bbf86a82",
      ...extra,
    });
  const commits = [
    publicado(26, "2026-06-02", "reforma", "Reforma CPEUM (DOF 2026-06-02): art. 41", {
      decretos: ["284"],
      tituloDecreto: "DECRETO por el que se adiciona un inciso al artículo 41.",
      decretoFuentes: ["https://www.diputados.gob.mx/LeyesBiblio/ref/dof/CPEUM_ref_284_02jun26.pdf"],
      modificados: ["041"],
      textos: art("041"),
      verificacion: "extraido",
      parrafosSinCotejar: null,
      fuente: "https://web.archive.org/web/20260604150420id_/https://www.diputados.gob.mx/LeyesBiblio/pdf/CPEUM.pdf",
      transitorios: ["284"],
      textosTransitorios: { 284: { ruta: "transitorios/284.md", antes: null, despues: "## Artículo transitorio único\n\nEntrará en vigor al día siguiente." } },
    }),
    publicado(25, "2026-06-02", "reforma", "Reforma CPEUM (DOF 2026-06-02): art. 35", {
      decretos: ["283"],
      modificados: ["035"],
      textos: art("035"),
      transitorios: ["258"],
      textosTransitorios: { 258: { ruta: "transitorios/258.md", antes: "## Artículo transitorio segundo\n\nAntes.", despues: "## Artículo transitorio segundo\n\nDespués." } },
    }),
    publicado(24, "1966-10-22", "erratas", "Aclaración CPEUM (DOF 1966-10-22): art. 73", {
      decretos: ["64"],
      modificados: ["073"],
      textos: art("073"),
      parrafosSinCotejar: 5,
      parrafosCotejoOptico: 2,
      parrafosDistintos: 1,
    }),
    publicado(23, "1921-07-08", "reforma", "Reforma CPEUM (DOF 1921-07-08): art. 73", { decretos: ["1"], modificados: ["073"], textos: art("073") }),
    publicado(22, "1917-02-06", "erratas", "Fe de erratas CPEUM (DOF 1917-02-06): art. 35", { modificados: ["035"], textos: art("035") }),
    publicado(21, "1917-02-05", "alta", "Constitución de 1917 (DOF 1917-02-05)", {
      padre: null,
      articulosArchivo: ["035", "041", "073"].map((k) => ({ estado: "A", ruta: `articulos/${k}.md` })),
    }),
  ].map((c, orden) => ({ ...c, repo: REPOS.cpeum, orden }));
  // reformas.json de la línea trae también las fechas de las erratas.
  const reformas = { cpeum: ["1917-02-06", "1921-07-08", "1966-10-22", "2026-06-02"].map((fecha) => ({ fecha, articulos: 1, claves: ["073"] })) };
  const articulos = { cpeum: ["035", "041", "073"].map((clave) => ({ clave, etiqueta: `Artículo ${Number(clave)}.`, numero: Number(clave) })) };
  const version = { ...commit(130, "2010-01-01T12:00:00Z", "version", { documento: "cpeum", publicaciones: ["2010-01-01"], retirados: [] }), repo: "historico", orden: 0 };
  return {
    ...historial(),
    [REPOS.cpeum]: { ok: true, datos: { repo: REPOS.cpeum, commits, nombres: {}, reformas, articulos } },
    historico: { ok: true, datos: { repo: "historico", commits: [version] } },
  };
}

test("línea del tiempo: manda la publicación, no la fecha del commit", () => {
  const m = modelo(lineaDelTiempo());
  const d = m.documentos.get("cpeum");
  assert.ok(d.linea);
  assert.deepEqual(d.cambios.map((c) => c.dia), ["2026-06-02", "2026-06-02", "1966-10-22", "1921-07-08", "1917-02-06", "1917-02-05"]);
  assert.deepEqual(d.cambios.map((c) => c.clase), ["reforma", "reforma", "erratas", "reforma", "erratas", "alta"]);
  assert.ok(d.cambios.every((c) => c.registrado === null));
  assert.equal(d.versiones.length, 0, "main ya trae la historia completa: las versiones del histórico no se repiten");
  assert.deepEqual(
    d.reformasAnteriores.map((r) => [r.fecha, r.claves]),
    [["1921-07-08", ["073"]], ["2026-06-02", ["035", "041"]]],
    "las fechas de reforma salen de sus commits de reforma, sin las erratas",
  );
  assert.equal(d.vida.articulos.find((a) => a.clave === "073").fechas.length, 1);
  assert.equal(m.documentos.get("lgs").linea, false);
  assert.equal(m.documentos.get("lgs").cambios[0].registrado, "2026-12-20");

  const archivos = paginasBitacora(m, "2026-12-21T00:00:00Z", null);
  const de = (n) => `bitacora/cpeum/${SHA(n).slice(0, 12)}`;
  for (const [ruta, contenido] of archivos) {
    if (!ruta.startsWith("bitacora/cpeum/")) continue;
    assert.ok(!/1970-01-02|enero de 1970/.test(contenido), `${ruta} no menciona la fecha del commit`);
    assert.ok(!/[Rr]egistrad[oa] el/.test(contenido), `${ruta} no dice cuándo se registró`);
  }
  for (const pagina of ["index", "altas"]) assert.ok(!/enero de 1970/.test(archivos.get(`bitacora/${pagina}.html`)));

  const original = archivos.get(`${de(21)}.html`);
  assert.ok(original.includes("<h1>Constitución de 1917</h1>") && original.includes("Texto original, con 3 artículos"));
  assert.ok(!original.includes("Alta"));
  const historia = archivos.get("bitacora/cpeum/index.html");
  assert.ok(historia.includes("Su historial empieza en su texto original, publicado el 5 de febrero de 1917, y tiene 3 reformas y 2 fes de erratas."));
  assert.ok(historia.includes("según las reformas de su historial") && !historia.includes('id="versiones"') && !historia.includes("Desde su alta"));
  assert.ok(historia.includes("en la copia que guarda el Internet Archive"));
  assert.ok(archivos.get("bitacora/altas.html").includes("febrero de 1917"));
  assert.ok(archivos.get("bitacora/lgs/index.html").includes("Desde su alta el"), "los demás documentos siguen empezando en su alta");

  const indice = archivos.get("bitacora/index.html");
  assert.ok(indice.includes('id="a1921"') && indice.includes('id="a1966"'), "las reformas y las erratas, en el año de su publicación");
  assert.ok(indice.includes("Un documento tiene su historia completa") && indice.includes("La historia de los demás empieza"));
});

test("línea del tiempo: erratas con su nombre y su diferencia, decreto, verificación y transitorios", () => {
  const m = modelo(lineaDelTiempo());
  const archivos = paginasBitacora(m, "2026-12-21T00:00:00Z", null);
  const de = (n) => `bitacora/cpeum/${SHA(n).slice(0, 12)}`;

  const aclaracion = archivos.get(`${de(24)}.html`);
  assert.ok(aclaracion.includes("<h1>Aclaración del 22 de octubre de 1966</h1>") && aclaracion.includes('id="texto"'));
  assert.ok(aclaracion.includes("Decreto que corrige") && aclaracion.includes("Número 64"));
  assert.ok(aclaracion.includes("5 párrafos no se pudieron cotejar letra por letra, 2 párrafos se cotejaron solo por lectura óptica del escaneo y 1 párrafo difiere de lo impreso en su decreto"));
  assert.ok(archivos.get(`${de(22)}.html`).includes("<h1>Fe de erratas del 6 de febrero de 1917</h1>"));
  assert.ok(archivos.get("bitacora/cpeum/index.html").includes('<span class="tipo t-erratas">Aclaración</span>'));

  const reforma = archivos.get(`${de(26)}.html`);
  assert.ok(reforma.includes("DECRETO por el que se adiciona un inciso al artículo 41.") && reforma.includes("Número 284 en la lista de la Cámara de Diputados"));
  assert.ok(reforma.includes('href="https://www.diputados.gob.mx/LeyesBiblio/ref/dof/CPEUM_ref_284_02jun26.pdf"'));
  assert.ok(reforma.includes("Extraído") && reforma.includes("Copia archivada del PDF"));
  assert.ok(reforma.includes("https://github.com/ceyusa/cpeum-decretos/tree/a369bbf86a82"));
  assert.ok(reforma.includes('id="transitorios"') && reforma.includes("/transitorios/284.md") && reforma.includes("Entrará en vigor al día siguiente."));
  const otra = archivos.get(`${de(25)}.html`);
  assert.ok(otra.includes("Reconstruido") && otra.includes("Ningún párrafo del texto completo en esa fecha quedó sin cotejar."));
  assert.ok(otra.includes('<span class="tipo">Modificado</span>') && otra.includes("<del>Antes</del>"), "un transitorio de un decreto anterior, con su diferencia");

  const md = archivos.get(`${de(26)}.md`);
  assert.ok(md.includes('decretos: ["284"]') && md.includes('verificacion: "extraido"') && !md.includes("registrado:"));
  assert.ok(md.includes("## Decreto y verificación") && md.includes("## Transitorios") && md.includes("#### Artículo transitorio único"));
  assert.ok(archivos.get("bitacora/lgs/" + SHA(5).slice(0, 12) + ".md").includes('registrado: "2026-11-11"'));

  const json = JSON.parse(archivos.get("bitacora/cambios.json"));
  const c = (n) => json.cambios.find((x) => x.sha === SHA(n));
  assert.equal(c(24).tipo, "erratas");
  assert.equal(c(24).nombre_tipo, "Aclaración");
  assert.equal(c(21).nombre_tipo, "Texto original");
  assert.deepEqual([c(26).verificacion, c(26).decretos, c(26).transitorios], ["extraido", ["284"], [`https://github.com/OpenCodice/${REPOS.cpeum}/blob/${SHA(26)}/transitorios/284.md`]]);
  assert.equal(c(24).parrafos_cotejo_optico, 2);
  assert.ok(json.nota.includes("`verificacion`"));
  assert.ok(!("verificacion" in c(5)) && !("decretos" in c(5)), "los demás cambios quedan como estaban");
  assert.ok(!JSON.parse(paginasBitacora(modelo(historial()), "2026-12-21T00:00:00Z", null).get("bitacora/cambios.json")).nota.includes("verificacion"));
});

test("línea del tiempo: el Atom solo lleva las reformas del último año", () => {
  const atom = paginasBitacora(modelo(lineaDelTiempo()), "2026-12-21T00:00:00Z", null).get("bitacora/reformas.xml");
  assert.equal((atom.match(/<entry>/g) ?? []).length, 3, "las dos de 2026 y la de la LGS; la de 1921 no es novedad");
  assert.ok(atom.includes("<id>tag:constitucion.app,2026:cpeum/2026-06-02/284</id>") && atom.includes("<updated>2026-06-02T12:00:00.000Z</updated>"));
  assert.ok(!atom.includes("1970") && !atom.includes("1921"));
});
