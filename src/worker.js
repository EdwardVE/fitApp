import { DurableObject } from "cloudflare:workers";
import { MIN, DIA, ETAPAS, tomas, hora } from "../public/agenda.js";
import { crearLlaves, enviar } from "./push.js";

const VENTANA = 20 * MIN; // un aviso más viejo que esto ya no se envía
const json = (d, status = 200) => Response.json(d, { status, headers: { "Cache-Control": "no-store" } });

// Solo se envía a los servicios de notificaciones de los navegadores.
function subValida(s, env) {
  try {
    const u = new URL(s.endpoint);
    if (typeof s.keys.p256dh !== "string" || typeof s.keys.auth !== "string") return false;
    if (env.PUSH_DE_PRUEBA && u.origin === env.PUSH_DE_PRUEBA) return true;
    return u.protocol === "https:" && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}
function limpiar(d, env) {
  const num = Number.isFinite, clave = k => typeof k === "string" && k.length < 60;
  new Intl.DateTimeFormat("en-US", { timeZone: d.tz }); // lanza si la zona no existe
  if (!num(d.v) || !Array.isArray(d.horarios) || d.horarios.length > 200 || !Array.isArray(d.hechas)) throw new Error("datos");
  return {
    v: d.v, tz: d.tz,
    horarios: d.horarios.map(x => {
      if (!clave(x.k) || !num(x.h) || x.h < 0 || x.h > 1439 || !num(x.c) || !Array.isArray(x.d)) throw new Error("horario");
      return { k: x.k, h: x.h, c: x.c, d: x.d.filter(n => n >= 0 && n <= 6) };
    }),
    hechas: d.hechas.filter(clave).slice(0, 600),
    pospuestas: Object.fromEntries(Object.entries(d.pospuestas ?? {}).filter(([k, t]) => clave(k) && num(t)).slice(0, 200)),
    sub: d.sub && subValida(d.sub, env) ? { endpoint: d.sub.endpoint, keys: { p256dh: d.sub.keys.p256dh, auth: d.sub.keys.auth } } : null,
  };
}

// Un objeto por teléfono. Guarda horas y tomas marcadas, nunca nombres de medicamentos.
export class Agenda extends DurableObject {
  async llaves() {
    let l = await this.ctx.storage.get("llaves");
    if (!l) await this.ctx.storage.put("llaves", l = await crearLlaves());
    return l;
  }
  async publica() { return (await this.llaves()).publica; }
  async guardar(d, origen) {
    const antes = await this.ctx.storage.get("datos");
    if (!antes || d.v >= antes.v) await this.ctx.storage.put({ datos: d, origen });
    await this.programar();
    return !!d.sub;
  }
  async probar() {
    const d = await this.ctx.storage.get("datos");
    if (!d?.sub) return "sin-sub";
    return enviar(d.sub, { titulo: "¡Guau! Soy Fita", texto: "Los avisos están funcionando.", tag: "prueba" }, await this.llaves(), await this.ctx.storage.get("origen"));
  }
  async borrar() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }

  async pendientes(ahora) {
    const d = await this.ctx.storage.get("datos");
    if (!d?.sub) return { d, avisos: [] };
    const hechas = new Set(d.hechas), enviados = (await this.ctx.storage.get("enviados")) ?? {}, avisos = [];
    for (const x of tomas(d.horarios, ahora - 6 * 60 * MIN, ahora + 8 * DIA, d.tz)) {
      if (hechas.has(x.key)) continue;
      const base = d.pospuestas[x.key] ?? x.t;
      ETAPAS.forEach((m, etapa) => {
        const t = base + m * MIN, id = `${x.key}|${base}|${etapa}`;
        if (t > ahora - VENTANA && !enviados[id]) avisos.push({ id, t, etapa, h: x.h });
      });
    }
    return { d, enviados, avisos };
  }
  async programar(minimo = 0) {
    const ahora = Date.now(), { avisos } = await this.pendientes(ahora);
    if (!avisos.length) return this.ctx.storage.deleteAlarm();
    await this.ctx.storage.setAlarm(Math.max(Math.min(...avisos.map(a => a.t)), ahora + minimo));
  }
  async alarm() {
    const ahora = Date.now(), { d, enviados, avisos } = await this.pendientes(ahora);
    const tocan = avisos.filter(a => a.t <= ahora);
    let espera = 0;
    if (tocan.length) {
      const peor = tocan.reduce((a, b) => (b.etapa > a.etapa ? b : a));
      const horas = [...new Set(tocan.map(a => a.h))];
      const texto = horas.length > 1 ? "Tienes varios pendientes. Abre la app para verlos." : `Tienes un pendiente de las ${hora(peor.h)}`;
      const r = await enviar(d.sub, { titulo: peor.etapa ? "Fita está brava" : "Fita te espera", texto, tag: "toma" }, await this.llaves(), await this.ctx.storage.get("origen"));
      if (r === "error") espera = MIN;
      else {
        for (const a of tocan) enviados[a.id] = ahora;
        for (const k in enviados) if (enviados[k] < ahora - 2 * DIA) delete enviados[k];
        await this.ctx.storage.put("enviados", enviados);
        if (r === "muerta") await this.ctx.storage.put("datos", { ...d, sub: null });
      }
    }
    await this.programar(espera);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), m = url.pathname.match(/^\/api\/([0-9a-f]{32})(\/llave|\/prueba)?$/);
    if (!m) return json({ error: "no existe" }, 404);
    const a = env.AGENDA.get(env.AGENDA.idFromName(m[1])), ruta = req.method + (m[2] ?? "");
    if (ruta === "GET/llave") return json({ llave: await a.publica() });
    if (ruta === "POST/prueba") return json({ resultado: await a.probar() });
    if (ruta === "DELETE") { await a.borrar(); return json({ ok: true }); }
    if (ruta === "PUT") {
      const texto = await req.text();
      if (texto.length > 64000) return json({ error: "muy grande" }, 413);
      let d;
      try { d = limpiar(JSON.parse(texto), env); } catch { return json({ error: "datos no válidos" }, 400); }
      return json({ avisos: await a.guardar(d, url.origin) });
    }
    return json({ error: "no permitido" }, 405);
  },
};
