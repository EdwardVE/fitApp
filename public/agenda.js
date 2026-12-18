// Cálculo de horarios. Lo usan tanto la app como el servidor.
export const MIN = 60000, DIA = 86400000;
export const ETAPAS = [0, 15, 45]; // minutos tras la hora: te espera, brava, último aviso

const formatos = new Map();
export function partes(ts, tz) {
  if (!formatos.has(tz)) formatos.set(tz, new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }));
  const p = Object.fromEntries(formatos.get(tz).formatToParts(ts).map(x => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const utc = (fecha, min) => { const [y, m, d] = fecha.split("-").map(Number); return Date.UTC(y, m - 1, d, 0, min); };
export function epoch(fecha, min, tz) {
  const meta = utc(fecha, min);
  let t = meta;
  for (let i = 0; i < 2; i++) { const p = partes(t, tz); t += meta - utc(p.fecha, p.min); }
  return t;
}
export const sumaDias = (fecha, n) => new Date(utc(fecha, 0) + n * DIA).toISOString().slice(0, 10);
export const diaSemana = fecha => new Date(utc(fecha, 0)).getUTCDay();

// horarios: [{k, h: minuto del día, d: [días 0-6], c: creado en}] -> tomas entre dos momentos
export function tomas(horarios, desde, hasta, tz) {
  const lista = [], fin = partes(hasta, tz).fecha;
  for (let f = partes(desde, tz).fecha; f <= fin; f = sumaDias(f, 1)) {
    const dia = diaSemana(f);
    for (const x of horarios) {
      if (!x.d.includes(dia)) continue;
      const t = epoch(f, x.h, tz);
      if (t >= desde && t <= hasta && t >= x.c) lista.push({ key: `${x.k}.${f}`, t, h: x.h, x });
    }
  }
  return lista.sort((a, b) => a.t - b.t);
}
export function hora(min) {
  const h = Math.floor(min / 60);
  return `${h % 12 || 12}:${String(min % 60).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
}
