# FitApp

App web instalable que recuerda medicamentos. Un Worker de Cloudflare sirve la app y envía los avisos.

## Publicar

Necesitas Node 22 o posterior y una cuenta gratuita de Cloudflare con el correo verificado.

```
npm install
npx wrangler login
npm run deploy
```

La primera vez pide elegir un subdominio `workers.dev`. Al final muestra la dirección, parecida a `https://fitapp.tu-subdominio.workers.dev`. Las llaves de notificación se crean solas.

## Instalar en el iPhone (iOS 16.4 o posterior)

1. Abre la dirección en Safari.
2. Compartir (o menú ⋯ y Compartir) > Agregar a Inicio, con «Abrir como app web» activo.
3. Abre a Fita desde el ícono y toca Activar avisos > Permitir.
4. Agrega las medicinas. En Ajustes, usa «Enviar aviso de prueba».

## Cómo funciona

- `public/agenda.js`: cálculo de horarios, compartido por la app y el servidor.
- `public/app.js`: la app. Nombres e historial quedan en `localStorage`.
- `src/worker.js`: un Durable Object por teléfono guarda horas y tomas marcadas, y programa el siguiente aviso con una alarma (a la hora, +15 y +45 minutos).
- `src/push.js`: cifrado y firma de Web Push.

Para probar en el computador: `npm run dev`. Para actualizar: cambia el código y repite `npm run deploy`; los datos se conservan mientras no cambie la dirección.

Si borra el ícono de la pantalla de inicio, se pierden las medicinas y el historial.
