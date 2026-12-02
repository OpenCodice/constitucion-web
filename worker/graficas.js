// La gráfica de un resultado, para los clientes MCP que muestran vistas (MCP
// Apps): una especificación pequeña que arma código fijo con las cifras del
// propio resultado y que dibuja la vista de `vista.js`. No elige ni resume
// nada: son los mismos números del Markdown.
//
//   { tipo: "barras" | "columnas", titulo, subtitulo, series: [{ clave, nombre }],
//     filas: [{ etiqueta, valores, detalle?, url? }], nota, fuente: { nombre, url } }
//
// `barras` apila las series de cada fila en una barra horizontal; `columnas`
// es una serie en el tiempo. La `clave` de la serie decide su color.

import { SITIO } from "./datos.js";
import { siglaDeGrupo } from "./congreso.js";

const SENTIDOS = [
  ["a_favor", "A favor"],
  ["en_contra", "En contra"],
  ["abstenciones", "Abstención"],
  ["sin_votar", "Presente sin votar"],
  ["ausentes", "Ausente"],
];
const recortar = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export function graficaVotacion(v) {
  const grupos = v.por_grupo.length ? v.por_grupo : [{ grupo: "Total", ...v }];
  const series = SENTIDOS.filter(([clave]) => grupos.some((g) => g[clave]));
  if (!series.length) return null;
  return {
    tipo: "barras",
    titulo: recortar(v.asunto ?? `Votación ${v.id}`, 160),
    subtitulo: `${v.camara}${v.fecha ? ` · ${v.fecha}` : ""} · ${v.a_favor} a favor, ${v.en_contra} en contra, ${cuenta(v.abstenciones, "abstención", "abstenciones")}, ${cuenta(v.ausentes, "ausente", "ausentes")}`,
    series: series.map(([clave, nombre]) => ({ clave, nombre })),
    filas: grupos.map((g) => ({ etiqueta: siglaDeGrupo(g.grupo), valores: series.map(([clave]) => g[clave] ?? 0) })),
    nota: v.por_grupo.length
      ? `Votos por grupo parlamentario${v.por_grupo_origen === "votos_con_nombre" ? ", contados de los votos con nombre" : ", según el conteo de la fuente"}.`
      : "La fuente no publica las cuentas por grupo parlamentario de esta votación.",
    fuente: { nombre: `constitucion.app/congreso/votaciones/${v.id}`, url: v.url },
  };
}

export function graficaVotacionesPorLey(r) {
  if (!r.leyes.length) return null;
  return {
    tipo: "barras",
    titulo: "Votaciones divididas por ley",
    subtitulo: `${r.votaciones_contadas} votaciones nominales del ${r.periodo.desde} al ${r.periodo.hasta}`,
    series: [
      { clave: "principal", nombre: "Divididas" },
      { clave: "resto", nombre: "Las demás" },
    ],
    filas: r.leyes.map((l) => ({
      etiqueta: l.nombre ?? l.documento,
      valores: [l.divididas, l.votaciones - l.divididas],
      detalle: `División media ${l.division_media}, máxima ${l.division_maxima}`,
      url: l.url,
    })),
    nota: `Es dividida la votación en que el lado perdedor tuvo al menos ${Math.round(r.division_minima * 100)} % de los votos emitidos. Una votación de varias leyes cuenta en cada una.${r.paginas > 1 ? ` Página ${r.pagina} de ${r.paginas}.` : ""}`,
    fuente: { nombre: "constitucion.app/congreso/votaciones", url: `${SITIO}/congreso/votaciones/` },
  };
}

export function graficaReformasPorAnio(r) {
  if (!r.anios.length) return null;
  const porAnio = new Map(r.anios.map((a) => [a.anio, a]));
  const filas = [];
  for (let y = r.anios[0].anio; y <= r.anios.at(-1).anio; y++) {
    const a = porAnio.get(y);
    filas.push({ etiqueta: String(y), valores: [a?.fechas ?? 0], ...(a ? { detalle: cuenta(a.articulos, "artículo", "artículos") } : {}) });
  }
  return {
    tipo: "columnas",
    titulo: `Reformas por año: ${r.nombre}`,
    subtitulo: `${cuenta(r.fechas, "fecha de reforma", "fechas de reforma")} entre ${r.desde} y ${r.hasta}`,
    series: [{ clave: "principal", nombre: "Fechas de reforma" }],
    filas,
    nota: r.nota,
    fuente: { nombre: `constitucion.app/bitacora/${r.documento}`, url: r.bitacora },
  };
}
