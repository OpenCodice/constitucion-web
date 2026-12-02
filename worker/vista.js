// La vista que dibuja una gráfica en los clientes MCP que las muestran (MCP
// Apps, extensión `io.modelcontextprotocol/ui`): un documento HTML que el
// cliente carga en un iframe aislado y al que le entrega el resultado de la
// herramienta por postMessage (JSON-RPC). Dibuja la especificación de
// `graficas.js` y nada más: no pide nada a la red (el iframe no lo permite)
// ni carga nada de fuera, así que el estilo y el programa van dentro.
//
// Los colores de texto, fondo y borde son los que da el cliente
// (`hostContext.styles.variables`), con los del sitio de respaldo; el color
// de los datos es el de los hemiciclos (`scripts/lib/hemiciclo.mjs`).

export const URI_VISTA = "ui://opencodice/grafica";
export const MIME_VISTA = "text/html;profile=mcp-app";

const ESTILO = `
:root{color-scheme:light dark;
--texto:var(--color-text-primary,light-dark(#111111,#ededed));
--tenue:var(--color-text-secondary,light-dark(#6b6b6b,#a3a3a3));
--linea:var(--color-border-secondary,light-dark(#e4e4e4,#333333));
--fondo:var(--color-background-primary,light-dark(#ffffff,#161616));
--s-a_favor:light-dark(#2a78c4,#62a6ee);
--s-en_contra:light-dark(#c0362c,#f0766b);
--s-abstenciones:#8a8a8a;
--s-sin_votar:light-dark(#7057c8,#a68cf0);
--s-principal:light-dark(#225ea8,#41b6c4);
--s-resto:light-dark(#d6d6d6,#454545)}
*{box-sizing:border-box}
html,body{margin:0;background:transparent}
body{padding:14px 16px;color:var(--texto);font:14px/1.45 var(--font-sans,-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif)}
h1{margin:0;font-size:15px;line-height:1.35;font-weight:600;text-wrap:balance}
p{margin:0}
.sub{margin-top:2px;color:var(--tenue);font-size:13px}
.leyenda{display:flex;flex-wrap:wrap;gap:4px 14px;margin:12px 0 0;padding:0;list-style:none;color:var(--tenue);font-size:12px}
.leyenda li{display:inline-flex;align-items:center;gap:6px}
.m{display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--s-principal)}
.s-a_favor{background:var(--s-a_favor)}.s-en_contra{background:var(--s-en_contra)}.s-abstenciones{background:var(--s-abstenciones)}
.s-sin_votar{background:var(--s-sin_votar)}.s-principal{background:var(--s-principal)}.s-resto{background:var(--s-resto)}
.s-ausentes{background:transparent;border:1px solid var(--tenue)}
.barras{margin-top:12px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.fila{border-radius:4px;outline-offset:3px}
.cab{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px}
.etq{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.val{color:var(--tenue);font-variant-numeric:tabular-nums;white-space:nowrap}
.pista{display:flex;gap:2px;height:12px;margin-top:4px;min-width:4px}
.pista span{min-width:2px;flex-basis:0}
.pista span:last-child{border-radius:0 4px 4px 0}
.columnas{margin-top:26px;display:flex;align-items:flex-end;height:150px;border-bottom:1px solid var(--linea)}
.col{position:relative;flex:1 1 0;min-width:0;height:100%;display:flex;align-items:flex-end;justify-content:center;padding:0 1px;outline-offset:1px}
.col i{display:block;width:100%;max-width:28px;min-height:2px;border-radius:3px 3px 0 0;background:var(--s-principal)}
.col.cero i{display:none}
.col b{position:absolute;left:50%;transform:translateX(-50%);margin-bottom:3px;font-weight:400;font-size:11px;color:var(--tenue);font-variant-numeric:tabular-nums}
.col:hover i,.col:focus-visible i,.fila:hover .pista,.fila:focus-visible .pista{filter:brightness(1.18)}
.eje{display:flex;height:18px;color:var(--tenue);font-size:11px;font-variant-numeric:tabular-nums}
.eje span{position:relative;flex:1 1 0;min-width:0}
.eje em{position:absolute;top:3px;left:50%;transform:translateX(-50%);font-style:normal;white-space:nowrap}
.nota{margin-top:12px;color:var(--tenue);font-size:12px}
a{color:inherit;text-decoration:underline;text-underline-offset:2px}
details{margin-top:10px;font-size:12px;color:var(--tenue)}
summary{cursor:pointer;width:fit-content}
.tabla{max-height:260px;overflow:auto;margin-top:6px}
table{border-collapse:collapse;color:var(--texto);font-variant-numeric:tabular-nums}
th,td{padding:3px 12px 3px 0;text-align:right;border-bottom:1px solid var(--linea);font-weight:400}
th:first-child,td:first-child{text-align:left}
thead th{color:var(--tenue)}
#globo{position:fixed;z-index:2;display:none;max-width:260px;padding:7px 9px;border:1px solid var(--linea);border-radius:6px;background:var(--fondo);color:var(--texto);font-size:12px;line-height:1.4;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.12)}
#globo strong{display:block;font-weight:600;margin-bottom:2px}
#globo div{display:flex;align-items:center;gap:6px;font-variant-numeric:tabular-nums}
#globo small{display:block;margin-top:2px;color:var(--tenue);font-size:12px}
.vacio{color:var(--tenue);font-size:13px}
`;

// Sin plantillas de texto ni acentos graves: este programa viaja dentro de
// una plantilla de JavaScript.
const PROGRAMA = `
(function () {
  var raiz = document.getElementById("grafica");
  var globo = document.getElementById("globo");
  var pendientes = {};
  var consecutivo = 0;
  var numero = new Intl.NumberFormat("es-MX");

  function enviar(m) { window.parent.postMessage(m, "*"); }
  function pedir(metodo, params) {
    var id = ++consecutivo;
    return new Promise(function (ok, mal) {
      pendientes[id] = [ok, mal];
      enviar({ jsonrpc: "2.0", id: id, method: metodo, params: params });
    });
  }
  function avisar(metodo, params) { enviar({ jsonrpc: "2.0", method: metodo, params: params || {} }); }

  function el(etiqueta, clase, texto) {
    var x = document.createElement(etiqueta);
    if (clase) x.className = clase;
    if (texto != null) x.textContent = texto;
    return x;
  }

  function contexto(c) {
    if (!c) return;
    if (c.theme === "light" || c.theme === "dark") document.documentElement.style.colorScheme = c.theme;
    var v = c.styles && c.styles.variables;
    if (v) for (var k in v) if (k.indexOf("--") === 0 && v[k]) document.documentElement.style.setProperty(k, v[k]);
  }

  function abrir(url) {
    pedir("ui/open-link", { url: url }).catch(function () {});
  }
  function enlace(texto, url) {
    var a = el("a", null, texto);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.addEventListener("click", function (e) { e.preventDefault(); abrir(url); });
    return a;
  }

  function mostrarGlobo(e, g, fila) {
    globo.textContent = "";
    globo.appendChild(el("strong", null, fila.etiqueta));
    g.series.forEach(function (s, i) {
      if (g.series.length > 1 && !fila.valores[i]) return;
      var d = el("div");
      if (g.series.length > 1) d.appendChild(el("span", "m s-" + s.clave));
      d.appendChild(document.createTextNode(numero.format(fila.valores[i]) + " · " + s.nombre.toLowerCase()));
      globo.appendChild(d);
    });
    if (fila.detalle) globo.appendChild(el("small", null, fila.detalle));
    globo.style.display = "block";
    var caja = e.currentTarget.getBoundingClientRect();
    var x = e.clientX != null && e.type !== "focus" ? e.clientX : caja.left + caja.width / 2;
    var y = e.clientY != null && e.type !== "focus" ? e.clientY : caja.top;
    var ancho = globo.offsetWidth, alto = globo.offsetHeight;
    globo.style.left = Math.max(4, Math.min(x + 12, window.innerWidth - ancho - 4)) + "px";
    globo.style.top = (y - alto - 10 < 4 ? y + 16 : y - alto - 10) + "px";
  }
  function conGlobo(nodo, g, fila) {
    nodo.tabIndex = 0;
    ["pointerenter", "pointermove", "focus"].forEach(function (t) {
      nodo.addEventListener(t, function (e) { mostrarGlobo(e, g, fila); });
    });
    ["pointerleave", "blur"].forEach(function (t) {
      nodo.addEventListener(t, function () { globo.style.display = "none"; });
    });
  }

  function suma(xs) { return xs.reduce(function (a, b) { return a + b; }, 0); }

  function barras(g) {
    var caja = el("div", "barras");
    var maximo = Math.max.apply(null, g.filas.map(function (f) { return suma(f.valores); })) || 1;
    g.filas.forEach(function (f) {
      var total = suma(f.valores);
      var fila = el("div", "fila");
      var cab = el("div", "cab");
      var etq = el("span", "etq");
      if (f.url) etq.appendChild(enlace(f.etiqueta, f.url)); else etq.textContent = f.etiqueta;
      etq.title = f.etiqueta;
      cab.appendChild(etq);
      cab.appendChild(el("span", "val", numero.format(total)));
      fila.appendChild(cab);
      var pista = el("div", "pista");
      pista.style.width = (total / maximo) * 100 + "%";
      f.valores.forEach(function (v, i) {
        if (!v) return;
        var s = el("span", "s-" + g.series[i].clave);
        s.style.flexGrow = v;
        pista.appendChild(s);
      });
      fila.appendChild(pista);
      conGlobo(fila, g, f);
      caja.appendChild(fila);
    });
    return caja;
  }

  function columnas(g) {
    var marco = el("div");
    var caja = el("div", "columnas");
    var eje = el("div", "eje");
    var valores = g.filas.map(function (f) { return f.valores[0]; });
    var maximo = Math.max.apply(null, valores) || 1;
    var cima = valores.indexOf(maximo);
    var n = g.filas.length;
    var paso = n > 60 ? 20 : n > 30 ? 10 : n > 12 ? 5 : 1;
    g.filas.forEach(function (f, i) {
      var col = el("div", "col" + (f.valores[0] ? "" : " cero"));
      var alto = (f.valores[0] / maximo) * 100;
      var barra = el("i");
      barra.style.height = alto + "%";
      col.appendChild(barra);
      if (i === cima) {
        var b = el("b", null, numero.format(maximo));
        b.style.bottom = alto + "%";
        col.appendChild(b);
      }
      if (f.valores[0]) conGlobo(col, g, f);
      caja.appendChild(col);
      var marca = el("span");
      var anio = Number(f.etiqueta);
      var rotular = paso === 1 || (isFinite(anio) ? anio % paso === 0 : i % paso === 0);
      if (rotular) marca.appendChild(el("em", null, f.etiqueta));
      eje.appendChild(marca);
    });
    marco.appendChild(caja);
    marco.appendChild(eje);
    return marco;
  }

  function tabla(g) {
    var d = el("details");
    d.appendChild(el("summary", null, "Ver los datos"));
    var caja = el("div", "tabla");
    var t = el("table");
    var cab = el("tr");
    cab.appendChild(el("th", null, ""));
    g.series.forEach(function (s) { cab.appendChild(el("th", null, s.nombre)); });
    var thead = el("thead");
    thead.appendChild(cab);
    t.appendChild(thead);
    var cuerpo = el("tbody");
    g.filas.forEach(function (f) {
      if (g.tipo === "columnas" && !f.valores[0]) return;
      var tr = el("tr");
      tr.appendChild(el("td", null, f.etiqueta));
      f.valores.forEach(function (v) { tr.appendChild(el("td", null, numero.format(v))); });
      cuerpo.appendChild(tr);
    });
    t.appendChild(cuerpo);
    caja.appendChild(t);
    d.appendChild(caja);
    return d;
  }

  function valida(g) {
    return g && (g.tipo === "barras" || g.tipo === "columnas") && Array.isArray(g.series) && g.series.length && Array.isArray(g.filas) && g.filas.length;
  }

  function pintar(resultado) {
    var g = resultado && resultado.structuredContent && resultado.structuredContent.grafica;
    raiz.textContent = "";
    if (!valida(g)) {
      raiz.appendChild(el("p", "vacio", resultado && resultado.isError ? "La consulta no dio resultado." : "Este resultado no tiene gráfica: está completo en el texto de la respuesta."));
      return;
    }
    raiz.appendChild(el("h1", null, g.titulo));
    if (g.subtitulo) raiz.appendChild(el("p", "sub", g.subtitulo));
    if (g.series.length > 1) {
      var leyenda = el("ul", "leyenda");
      g.series.forEach(function (s) {
        var li = el("li");
        li.appendChild(el("span", "m s-" + s.clave));
        li.appendChild(document.createTextNode(s.nombre));
        leyenda.appendChild(li);
      });
      raiz.appendChild(leyenda);
    }
    raiz.appendChild(g.tipo === "columnas" ? columnas(g) : barras(g));
    var nota = el("p", "nota");
    if (g.nota) nota.appendChild(document.createTextNode(g.nota + " "));
    if (g.fuente && /^https:/.test(g.fuente.url)) {
      nota.appendChild(document.createTextNode("Fuente: "));
      nota.appendChild(enlace(g.fuente.nombre, g.fuente.url));
    }
    raiz.appendChild(nota);
    raiz.appendChild(tabla(g));
  }

  window.addEventListener("message", function (e) {
    if (e.source !== window.parent) return;
    var m = e.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (!m.method) {
      var p = pendientes[m.id];
      if (!p) return;
      delete pendientes[m.id];
      if (m.error) p[1](m.error); else p[0](m.result);
    } else if (m.method === "ui/notifications/tool-result") pintar(m.params);
    else if (m.method === "ui/notifications/host-context-changed") contexto(m.params);
    else if (m.id != null) {
      if (m.method === "ui/resource-teardown" || m.method === "ping") enviar({ jsonrpc: "2.0", id: m.id, result: {} });
      else enviar({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Método no disponible" } });
    }
  });

  var yo = { name: "opencodice-grafica", version: "1.0.0" };
  pedir("ui/initialize", { protocolVersion: "2026-01-26", appInfo: yo, clientInfo: yo, appCapabilities: {}, capabilities: {} })
    .then(function (r) { contexto(r && r.hostContext); }, function () {})
    .then(function () {
      avisar("ui/notifications/initialized");
      if (window.ResizeObserver) {
        var ultimo = 0;
        new ResizeObserver(function () {
          var alto = Math.ceil(document.documentElement.getBoundingClientRect().height);
          if (alto === ultimo) return;
          ultimo = alto;
          avisar("ui/notifications/size-changed", { width: Math.ceil(window.innerWidth), height: alto });
        }).observe(document.documentElement);
      }
    });
})();
`;

export const HTML_VISTA = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OpenCodice: gráfica</title>
<style>${ESTILO}</style>
</head>
<body>
<main id="grafica"><p class="vacio">Cargando la gráfica…</p></main>
<div id="globo" role="tooltip"></div>
<script>${PROGRAMA}</script>
</body>
</html>
`;
