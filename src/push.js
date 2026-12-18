// Web Push sin dependencias: cifrado aes128gcm (RFC 8291) y firma VAPID (RFC 8292).
const enc = new TextEncoder();
export const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const deB64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const une = (...p) => { const r = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length; } return r; };

export async function crearLlaves() {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { publica: b64u(await crypto.subtle.exportKey("raw", par.publicKey)), privada: await crypto.subtle.exportKey("jwk", par.privateKey) };
}
async function hkdf(salt, ikm, info, largo) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, largo * 8));
}
export async function cifrar(texto, llaves) {
  const ua = deB64u(llaves.p256dh), auth = deB64u(llaves.auth), curva = { name: "ECDH", namedCurve: "P-256" };
  const par = await crypto.subtle.generateKey(curva, true, ["deriveBits"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const suya = await crypto.subtle.importKey("raw", ua, curva, false, []);
  const secreto = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: suya }, par.privateKey, 256));
  const ikm = await hkdf(auth, secreto, une(enc.encode("WebPush: info\0"), ua, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const iv = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const datos = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, une(enc.encode(texto), new Uint8Array([2]))));
  return une(salt, new Uint8Array([0, 0, 16, 0, 65]), pub, datos);
}
export async function firmar(endpoint, llaves, contacto) {
  const parte = o => b64u(enc.encode(JSON.stringify(o)));
  const base = parte({ typ: "JWT", alg: "ES256" }) + "." + parte({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contacto });
  const k = await crypto.subtle.importKey("jwk", llaves.privada, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return base + "." + b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(base)));
}
// Devuelve "ok", "muerta" (la suscripción ya no existe) o "error" (se puede reintentar)
export async function enviar(sub, mensaje, llaves, contacto) {
  try {
    const r = await fetch(sub.endpoint, {
      method: "POST",
      headers: { Authorization: `vapid t=${await firmar(sub.endpoint, llaves, contacto)}, k=${llaves.publica}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "900", Urgency: "high" },
      body: await cifrar(JSON.stringify(mensaje), sub.keys),
    });
    if (r.ok) return "ok";
    console.log("push rechazado", r.status, (await r.text()).slice(0, 200));
    return r.status === 404 || r.status === 410 ? "muerta" : "error";
  } catch (e) { console.log("push falló", e.message); return "error"; }
}
