import { MIN, DIA, partes, epoch, sumaDias, diaSemana, tomas, hora } from "/agenda.js";

const $ = id => document.getElementById(id);
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const instalada = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const html = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ic = (n, c = "") => `<svg class="ic ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const azar = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
const DIAS = ["D", "L", "M", "M", "J", "V", "S"], NOMBRES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

// ---------- Datos (viven en el teléfono) ----------
// meds: [{id, n, nota, d:[días], hs:[{h, c}]}]   log: {clave: {s:"t"|"o", a, n, h, t}}   z: {clave: hasta}
let D = { id: azar(16), meds: [], log: {}, z: {}, tema: "auto", v: 0 };
try { D = { ...D, ...JSON.parse(localStorage.getItem("fita") ?? "{}") }; } catch {}
let vista = "hoy", sub = null, avisos = "cargando", enLinea = true;

function guardar() {
  const limite = Date.now() - 120 * DIA;
  for (const k in D.log) if (D.log[k].t < limite) delete D.log[k];
  for (const k in D.z) if (D.z[k] < Date.now() - DIA) delete D.z[k];
  D.v = Math.max(Date.now(), D.v + 1);
  localStorage.setItem("fita", JSON.stringify(D));
}
const horarios = () => D.meds.flatMap(m => m.hs.map(x => ({ k: `${m.id}.${x.h}`, h: x.h, c: x.c, d: m.d, m })));

// ---------- Servidor de avisos ----------
const api = (ruta, o) => fetch(`/api/${D.id}${ruta}`, { signal: AbortSignal.timeout(12000), ...o }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
async function sincronizar() {
  if (!sub) return;
  const desde = Date.now() - 2 * DIA;
  try {
    await api("", { method: "PUT", body: JSON.stringify({ v: D.v, tz: TZ, sub: sub.toJSON(), pospuestas: D.z,
      horarios: horarios().map(({ k, h, c, d }) => ({ k, h, c, d })), hechas: Object.keys(D.log).filter(k => D.log[k].t > desde) }) });
    enLinea = true;
  } catch { enLinea = false; }
  pintarAviso();
}
function cambio() { guardar(); pintar(); sincronizar(); }

async function revisarAvisos() {
  if (esIOS && !instalada) avisos = "instalar";
  else if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) avisos = "no";
  else if (Notification.permission === "denied") avisos = "bloqueados";
  else {
    sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    avisos = sub && Notification.permission === "granted" ? "si" : "activar";
  }
  if (avisos !== "si") sub = null;
  pintar();
  sincronizar();
}
async function activar(b) {
  b.textContent = "Activando…";
  try {
    if (await Notification.requestPermission() === "granted") {
      const { llave } = await api("/llave");
      const clave = Uint8Array.from(atob(llave.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
      await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
      navigator.storage?.persist?.();
    }
    await revisarAvisos();
  } catch { b.textContent = "No se pudo. Reintentar"; }
}
async function probar(b) {
  b.textContent = "Enviando…";
  await sincronizar();
  const { resultado } = await api("/prueba", { method: "POST" }).catch(() => ({}));
  b.textContent = resultado === "ok" ? "Enviado" : "No se pudo. Reintentar";
}

// ---------- Estado de Fita ----------
function calcular(ahora = Date.now()) {
  const hoy = partes(ahora, TZ).fecha, ini = epoch(hoy, 0, TZ), fin = epoch(sumaDias(hoy, 1), 0, TZ) - 1;
  // Incluye lo que quedó sin marcar poco antes de medianoche.
  const lista = tomas(horarios(), ini - 3 * 60 * MIN, fin, TZ).filter(x => x.t >= ini || !D.log[x.key] || D.log[x.key].a >= ini);
  for (const x of lista) { x.l = D.log[x.key]; x.z = !x.l && D.z[x.key] > ahora ? D.z[x.key] : 0; x.toca = !x.l && !x.z && x.t <= ahora; x.tarde = x.toca && ahora >= x.t + 15 * MIN; }
  // Tomas ya marcadas de medicinas que se borraron o cambiaron de hora hoy.
  const vistas = new Set(lista.map(x => x.key));
  for (const [key, l] of Object.entries(D.log)) if (l.t >= ini && l.t <= fin && !vistas.has(key)) lista.push({ key, t: l.t, h: l.h, l, x: { m: { n: l.n } } });
  return lista.sort((a, b) => a.t - b.t);
}
const reloj = ts => hora(partes(ts, TZ).min);
const punto = s => (s.endsWith(".") ? s : s + ".");

function pintarHoy() {
  const ahora = Date.now(), min = partes(ahora, TZ).min, L = calcular(ahora);
  const abiertas = L.filter(x => !x.l), tarde = abiertas.filter(x => x.tarde), toca = abiertas.filter(x => x.toca), pos = abiertas.find(x => x.z), sig = abiertas.find(x => x.t > ahora), tomadas = L.filter(x => x.l?.s === "t").length;
  let k, dice, det;
  if (!D.meds.length) [k, dice, det] = ["espera", "Hola, soy Fita", "Agrega tus medicinas y yo te acompaño a tomarlas a tiempo."];
  else if (tarde.length) [k, dice, det] = ["brava", tarde.length > 1 ? `¡Ve, mirá! Faltan ${tarde.length} tomas` : "¡Ve, mirá! Falta una toma", `Era a las ${hora(tarde[0].h)} Si dudas por la hora, revisa la indicación de tu médico o farmacéutico.`];
  else if (toca.length) [k, dice, det] = ["espera", "Ya es hora", "Fita te está esperando."];
  else if (pos) [k, dice, det] = ["espera", "Te espero un ratico", `Fita vuelve a avisarte a las ${punto(reloj(pos.z))}`];
  else if ((!abiertas.length && min >= 1290) || min < 300) [k, dice, det] = ["dormida", abiertas.length ? "Fita está durmiendo" : "Todo listo por hoy", sig ? `La próxima es a las ${punto(hora(sig.h))}` : "Fita ya se durmió. Hasta mañana."];
  else [k, dice, det] = [tomadas ? "feliz" : "espera", tomadas ? "¡Fita está feliz!" : "Todo tranquilo", sig ? `La próxima es a las ${punto(hora(sig.h))}` : "No queda nada pendiente por hoy."];
  $("fita").setAttribute("class", k); $("fita-t").textContent = `Fita ${k === "espera" ? "esperando" : k}`;
  $("dice").textContent = dice; if ($("detalle").textContent !== det) $("detalle").textContent = det;
  $("cuenta").textContent = L.length ? `${tomadas} de ${L.length}` : "";
  const filas = L.map(x => {
    const n = html(x.x.m.n), est = x.l?.s === "t" ? `Tomada ${reloj(x.l.a)}` : x.l ? "Omitida" : x.z ? `Pospuesta hasta ${reloj(x.z)}` : x.tarde ? "Atrasada" : x.toca ? "Ahora" : "Pendiente";
    const c = x.l?.s === "t" ? "bien" : x.tarde ? "mal" : "suave", antes = !x.l && !x.z && !x.toca && x.t - ahora <= 60 * MIN;
    return `<div class="toma"><div class="cab">${ic(x.l?.s === "t" ? "ok" : x.l ? "om" : "hoy", c)}<div class="txt"><b>${n}</b><small>${hora(x.h)} · <span class="${c}" style="font-size:13px">${est}</span>${x.x.m.nota ? `<br>${html(x.x.m.nota)}` : ""}</small></div>${x.l ? `<button data-a="deshacer" data-k="${x.key}" aria-label="Deshacer ${n}">${ic("des")}</button>` : ""}</div>${
      x.toca || x.z || antes ? `<button class="${antes ? "sec" : "pri"}" style="margin-top:8px" data-a="tomar" data-k="${x.key}">Ya me la tomé</button>` : ""}${x.toca || x.z ? `<div class="dos"><button data-a="luego" data-k="${x.key}">En 10 min</button><button data-a="omitir" data-k="${x.key}">Omitir</button></div>` : ""}</div>`;
  }).join("");
  const nuevo = avisos === "instalar" && !D.meds.length ? "" : !D.meds.length ? `<button class="pri" data-a="nueva">Agregar medicina</button>` : filas ? `<div class="tarjeta">${filas}</div>` : `<div class="tarjeta nota suave">Hoy no tienes tomas.</div>`;
  if ($("lista").dataset.h !== nuevo) { $("lista").innerHTML = nuevo; $("lista").dataset.h = nuevo; }
}
function pintarAviso() {
  const t = {
    instalar: `<b>Instala a Fita en tu iPhone</b><ol><li>En Safari toca Compartir. Si no lo ves, está en el menú ⋯</li><li>Elige «Agregar a Inicio» y deja activo «Abrir como app web»</li><li>Abre a Fita desde el ícono nuevo</li></ol><p class="suave">Agrega tus medicinas después, desde el ícono. Lo que guardes aquí en Safari no pasa a la app.</p>`,
    activar: `<b>Activa los avisos</b><p class="suave">Así Fita puede recordarte cada toma, aunque la app esté cerrada.</p><button class="pri" data-a="activar">Activar avisos</button>`,
    bloqueados: `<b>Los avisos están bloqueados</b><p class="suave">Actívalos en Ajustes del teléfono, en Notificaciones, Fita.</p>`,
    no: `<b>Este navegador no permite avisos</b><p class="suave">En iPhone necesitas iOS 16.4 o posterior.</p>`,
    si: enLinea ? "" : `<b>Sin conexión</b><p class="suave">Lo que marcaste está guardado aquí, pero Fita puede seguir avisándote hasta que vuelva el internet.</p>`,
  }[avisos] ?? "";
  const h = t ? `<div class="tarjeta nota">${t}</div>` : "";
  if ($("aviso").dataset.h !== h) { $("aviso").innerHTML = h; $("aviso").dataset.h = h; }
}

// ---------- Otras pantallas ----------
const textoDias = d => (d.length === 7 ? "Todos los días" : [1, 2, 3, 4, 5, 6, 0].filter(n => d.includes(n)).map(n => NOMBRES[n].slice(0, 3)).join(", "));
function pintarMedicinas() {
  $("v-med").innerHTML = (D.meds.length ? `<div class="tarjeta">${D.meds.map(m => `<div class="toma"><div class="cab">${ic("med", "suave")}<div class="txt"><b>${html(m.n)}</b><small>${m.hs.map(x => hora(x.h)).join(" · ")}<br>${textoDias(m.d)}${m.nota ? `<br>${html(m.nota)}` : ""}</small></div><button data-a="editar" data-k="${m.id}" aria-label="Editar ${html(m.n)}">Editar</button></div></div>`).join("")}</div>` : `<div class="tarjeta nota suave">Aún no hay medicinas. Copia el nombre y las horas de la fórmula.</div>`) + `<button class="pri" data-a="nueva">Agregar medicina</button>`;
}
function historia(dias) {
  const ahora = Date.now(), m = new Map();
  for (const x of tomas(horarios(), ahora - dias * DIA, ahora, TZ)) m.set(x.key, { t: x.t, h: x.h, n: x.x.m.n, s: "", pend: x.t > ahora - 12 * 60 * MIN });
  for (const [k, l] of Object.entries(D.log)) if (l.t > ahora - dias * DIA) m.set(k, l);
  const g = {};
  for (const x of [...m.values()].sort((a, b) => a.t - b.t)) (g[partes(x.t, TZ).fecha] ??= []).push(x);
  return Object.entries(g).reverse();
}
const est = x => (x.s === "t" ? `Tomada ${reloj(x.a)}` : x.s === "o" ? "Omitida" : x.pend ? "Pendiente" : "Sin marcar");
const fechaLarga = f => `${NOMBRES[diaSemana(f)]} ${+f.slice(8)}/${+f.slice(5, 7)}`;
function pintarHistorial() {
  const H = historia(30);
  $("v-his").innerHTML = H.length ? `<button class="sec" data-a="compartir">Compartir últimos 30 días</button>` + H.map(([f, L]) => `<h3>${fechaLarga(f)} · ${L.filter(x => x.s === "t").length} de ${L.length}</h3><div class="tarjeta">${L.map(x => `<div class="toma fila"><div class="txt"><b>${html(x.n)}</b><small>${hora(x.h)}</small></div><small class="${x.s === "t" ? "bien" : x.s || x.pend ? "" : "mal"}">${est(x)}</small></div>`).join("")}</div>`).join("")
    : `<div class="tarjeta nota suave">Aquí aparecerán las tomas de cada día.</div>`;
}
async function compartir(b) {
  const text = "Historial de medicinas, últimos 30 días\n" + historia(30).map(([f, L]) => `\n${fechaLarga(f)}\n` + L.map(x => `- ${hora(x.h)} ${x.n}: ${est(x)}`).join("\n")).join("\n");
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); b.textContent = "Copiado"; } } catch {}
}
function pintarAjustes() {
  $("v-aju").innerHTML = `<h3>Apariencia</h3><div class="seg">${[["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]].map(([v, t]) => `<button data-a="tema" data-k="${v}" aria-pressed="${D.tema === v}" style="padding:0">${t}</button>`).join("")}</div>
  <h3>Avisos</h3>${avisos === "si" ? `<button class="sec" data-a="probar">Enviar aviso de prueba</button><p class="suave" style="margin:10px 4px">Fita avisa a la hora, a los 15 y a los 45 minutos si no has marcado la toma. El aviso no muestra el nombre de la medicina.</p>` : `<p class="suave" style="margin:0 4px">Los avisos no están activos. Mira la pantalla Hoy.</p>`}
  <h3>Privacidad</h3><p class="suave" style="margin:0 4px 12px">Los nombres y el historial se quedan en este teléfono. Al servidor solo van las horas y qué tomas ya marcaste.</p><button class="sec mal" data-a="borrarTodo">Borrar todos los datos</button>
  <p class="suave" style="margin:20px 4px">Fita es un recordatorio y no reemplaza la indicación de tu médico. Ten otro recordatorio si una toma es crítica.</p>`;
}

// ---------- Formulario ----------
let F = null;
const aHora = h => `${String(Math.floor(h / 60)).padStart(2, "0")}:${String(h % 60).padStart(2, "0")}`;
function abrir(m) {
  F = m ? { id: m.id, hs: m.hs.map(x => aHora(x.h)), d: [...m.d], n: m.n, nota: m.nota } : { id: null, hs: ["08:00"], d: [0, 1, 2, 3, 4, 5, 6], n: "", nota: "" };
  pintarHoja(); $("hoja").showModal();
}
function leer() { F.n = $("f-n").value; F.nota = $("f-nota").value; F.hs = [...document.querySelectorAll(".horas input")].map(i => i.value); }
function pintarHoja() {
  $("hoja").innerHTML = `<div class="fila" style="align-items:center"><h2>${F.id ? "Editar medicina" : "Nueva medicina"}</h2><button data-a="cerrar" aria-label="Cerrar">${ic("x")}</button></div>
  <label for="f-n">Nombre</label><input id="f-n" maxlength="60" autocomplete="off" value="${html(F.n)}">
  <label for="f-nota">Indicación, si quieres</label><input id="f-nota" maxlength="120" autocomplete="off" placeholder="1 tableta con comida" value="${html(F.nota)}">
  <label>Horas</label><div class="horas">${F.hs.map((h, i) => `<div><input type="time" aria-label="Hora ${i + 1}" value="${h}">${F.hs.length > 1 ? `<button data-a="menosHora" data-k="${i}" aria-label="Quitar hora ${i + 1}">${ic("x")}</button>` : ""}</div>`).join("")}</div>
  <button class="sec" style="margin-top:8px" data-a="masHora">Agregar otra hora</button>
  <label>Días</label><div class="dias">${[1, 2, 3, 4, 5, 6, 0].map(n => `<button data-a="dia" data-k="${n}" aria-pressed="${F.d.includes(n)}" aria-label="${NOMBRES[n]}">${DIAS[n]}</button>`).join("")}</div>
  <p id="error" role="alert"></p><button class="pri" data-a="guardarMed">Guardar</button>${F.id ? `<button class="sec mal" style="margin-top:8px" data-a="borrarMed">Borrar medicina</button>` : ""}`;
}
function confirmar(b, texto) { if (b.dataset.ya) return true; b.dataset.ya = 1; b.textContent = texto; return false; }

const ACC = {
  tomar: k => marcar(k, "t"), omitir: k => marcar(k, "o"),
  luego(k) { D.z[k] = Date.now() + 10 * MIN; cambio(); },
  deshacer(k) { delete D.log[k]; delete D.z[k]; cambio(); },
  nueva: () => abrir(), editar: k => abrir(D.meds.find(m => m.id === k)), cerrar: () => $("hoja").close(),
  masHora() { leer(); if (F.hs.length < 12) F.hs.push("20:00"); pintarHoja(); },
  menosHora(k) { leer(); F.hs.splice(+k, 1); pintarHoja(); },
  dia(k) { leer(); F.d = F.d.includes(+k) ? F.d.filter(n => n !== +k) : [...F.d, +k]; pintarHoja(); },
  guardarMed() {
    leer();
    const n = F.n.trim(), hs = [...new Set(F.hs.filter(Boolean).map(h => { const [a, b] = h.split(":").map(Number); return a * 60 + b; }))].sort((a, b) => a - b);
    const falta = !n ? "Escribe el nombre." : !hs.length ? "Elige al menos una hora." : !F.d.length ? "Elige al menos un día." : D.meds.length >= 30 && !F.id ? "Llegaste al máximo de 30 medicinas." : "";
    if (falta) return void ($("error").textContent = falta);
    const ant = D.meds.find(m => m.id === F.id);
    // Una hora nueva cuenta desde ahora: lo de antes no aparece como atrasado.
    const m = { id: F.id ?? azar(5), n, nota: F.nota.trim(), d: F.d, hs: hs.map(h => ant?.hs.find(x => x.h === h) ?? { h, c: Date.now() - MIN }) };
    D.meds = ant ? D.meds.map(x => (x === ant ? m : x)) : [...D.meds, m];
    $("hoja").close(); cambio();
  },
  borrarMed(k, b) { if (confirmar(b, "Toca otra vez para borrar")) { D.meds = D.meds.filter(m => m.id !== F.id); $("hoja").close(); cambio(); } },
  async borrarTodo(k, b) {
    if (!confirmar(b, "Toca otra vez para borrar todo")) return;
    try { await api("", { method: "DELETE" }); } catch { b.textContent = "Sin conexión. Reintentar"; return; }
    await sub?.unsubscribe().catch(() => {});
    localStorage.removeItem("fita"); location.reload();
  },
  tema(k) { D.tema = k; guardar(); pintarTema(); pintar(); },
  activar: (k, b) => activar(b), probar: (k, b) => probar(b), compartir: (k, b) => compartir(b),
};
function marcar(key, s) {
  const x = calcular().find(x => x.key === key);
  if (!x || x.l) return;
  D.log[key] = { s, a: Date.now(), t: x.t, h: x.h, n: x.x.m.n }; delete D.z[key]; cambio();
}

// ---------- Tema y navegación ----------
const noche = matchMedia("(prefers-color-scheme: dark)");
function pintarTema() {
  const dk = D.tema === "oscuro" || (D.tema === "auto" && noche.matches);
  document.documentElement.classList.toggle("dk", dk);
  document.querySelector("[name=theme-color]").content = dk ? "#000000" : "#F2F2F7";
  $("tema").innerHTML = `${ic(dk ? "sol" : "luna")}${dk ? "Claro" : "Oscuro"}`;
}
const VISTAS = { hoy: ["Hoy", pintarHoy], med: ["Medicinas", pintarMedicinas], his: ["Historial", pintarHistorial], aju: ["Ajustes", pintarAjustes] };
function pintar() { pintarAviso(); VISTAS[vista][1](); }
function ir(v) {
  vista = v; $("titulo").textContent = VISTAS[v][0];
  for (const k in VISTAS) $(`v-${k}`).hidden = k !== v;
  for (const b of document.querySelectorAll("nav button")) b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  pintar(); scrollTo(0, 0);
}
document.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.v) ir(b.dataset.v);
  else if (b.id === "tema") ACC.tema(document.documentElement.classList.contains("dk") ? "claro" : "oscuro");
  else ACC[b.dataset.a]?.(b.dataset.k, b);
});
noche.addEventListener("change", pintarTema);
setInterval(() => { if (!document.hidden && vista === "hoy") pintarHoy(); }, 10000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { pintar(); revisarAvisos(); } });
addEventListener("online", sincronizar);

localStorage.setItem("fita", JSON.stringify(D));
pintarTema(); ir("hoy");
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
revisarAvisos().catch(() => { avisos = "no"; pintarAviso(); });
