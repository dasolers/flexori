# Correo de empleos por rotación gratuita por lotes

## Qué cambió

El correo de empleos se enviaba como **Broadcast de Resend a toda la audiencia**
(~1.273 contactos). El plan gratuito de marketing de Resend cubre 1.000
contactos: al superarlo, el envío se rechaza. Por eso salía parcial y, al caer
el cron de Netlify, dejó de salir.

Ahora `netlify/functions/weekly-jobs.js` hace **envío transaccional individual
por rotación**:

- ~80 correos/día (límite gratuito transaccional: 100/día y 3.000/mes; quedan
  ~20/día de margen para correos de servicio como bienvenidas).
- Destinatarios desde Supabase (`waitlist`), ordenados por
  `weekly_jobs_sent_at` más antiguo, con quienes nunca lo han recibido primero.
- Tras cada envío aceptado se actualiza `weekly_jobs_sent_at`.
- Nadie recibe más seguido que cada ~13 días, aunque la lista se achique.
- Con ~1.273 personas, el ciclo completo tarda ~16 días: **cada persona recibe
  el correo cada 2-3 semanas**, gratis.
- Solo empleos reales de Remotive. Se eliminó el fallback de empleos de
  ejemplo inventados: con menos de 3 empleos reales, la corrida se cancela.
- La corrida se detiene ante el límite diario de Resend (429/cuota) o tras 5
  errores seguidos, y avisa a hola@flexori.work si algo falla en serio.
- Cada correo lleva enlace de baja real y firmado
  (`/api/unsubscribe-weekly`, token HMAC) más cabeceras `List-Unsubscribe`
  con one-click (RFC 8058). La baja se guarda en
  `waitlist.weekly_jobs_unsubscribed_at` y excluye a la persona de la rotación.

## Modos de la función (tras header `x-cron-secret`)

```bash
# Conteos sin enviar
curl -X POST "https://flexori.work/api/weekly-jobs?status=true" -H "x-cron-secret: $CRON_SECRET"

# Vista previa: empleos y cuántos destinatarios, sin enviar
curl -X POST "https://flexori.work/api/weekly-jobs?dry_run=true" -H "x-cron-secret: $CRON_SECRET"

# Enviar el lote del día
curl -X POST "https://flexori.work/api/weekly-jobs" -H "x-cron-secret: $CRON_SECRET"
```

## Disparo diario sin Netlify (GitHub Actions)

Cloudflare Pages no tiene cron propio. El disparo diario va por GitHub Actions.
Por permisos, Alejandro debe añadir el archivo y el secreto manualmente:

1. En GitHub → repo `flexori` → Settings → Secrets and variables → Actions:
   crear el secreto `CRON_SECRET` con el mismo valor que el secreto
   `CRON_SECRET` de Cloudflare Pages.
2. Crear `.github/workflows/weekly-jobs.yml` con este contenido (sustituye el
   workflow semanal anterior, que disparaba los lunes):

```yaml
name: Flexori correo de empleos (rotación diaria)
on:
  schedule:
    - cron: "0 14 * * *"   # diario 14:00 UTC (~09:00-10:00 en LATAM)
  workflow_dispatch:
jobs:
  send:
    runs-on: ubuntu-latest
    steps:
      - name: Invocar weekly-jobs (lote del día)
        run: |
          curl -fsS -X POST "https://flexori.work/api/weekly-jobs" \
            -H "x-cron-secret: ${{ secrets.CRON_SECRET }}" \
            -H "Content-Type: application/json" \
            -d '{}'
```

Ojo: `workflow_dispatch` (botón manual) envía correos reales a ~80 personas.

## Checklist para activar

1. Ejecutar en Supabase → SQL Editor:
   `supabase/migrations/20261219_weekly_jobs_rotation.sql`
   (añade `weekly_jobs_sent_at`, `weekly_jobs_unsubscribed_at` y el índice).
2. Confirmar en Cloudflare Pages las variables `SUPABASE_SERVICE_KEY`,
   `RESEND_API_KEY_FULL` y `CRON_SECRET`. Opcional: `UNSUBSCRIBE_SECRET`
   propio para firmar los enlaces de baja (si no existe, se usa `CRON_SECRET`;
   si luego se rota `CRON_SECRET`, los enlaces de baja ya enviados dejan de
   funcionar, por eso conviene uno propio y estable).
3. Publicar esta rama a producción solo con aprobación de Alejandro.
4. Probar `?status=true` y `?dry_run=true` antes del primer envío real.
5. Añadir el workflow diario y el secreto en GitHub (pasos de arriba).

## Riesgos y dudas abiertas

- **¿Supabase contiene toda la audiencia de Resend?** La rotación solo cubre a
  quienes estén en `waitlist`. `sync-audience.js` copiaba de Supabase a Resend,
  así que en principio Resend es un subconjunto, pero si alguien entró solo a
  Resend (p. ej. alta manual) no recibirá el correo. Comparar conteos con
  `?status=true` (total_en_waitlist) contra la audiencia de Resend antes de
  activar.
- **Duplicados en waitlist:** el lote deduplica por correo, pero la marca
  `weekly_jobs_sent_at` se actualiza por correo, así que filas duplicadas con
  el mismo email quedan marcadas a la vez. Bien.
- **Correo enviado sin registrar:** si Resend acepta y falla el PATCH en
  Supabase, esa persona puede recibirlo otra vez en una corrida siguiente.
  La corrida se detiene si pasa 5 veces seguidas.
- **Presupuesto compartido:** los 100/día gratuitos se comparten con
  bienvenidas, seguimiento y reactivación. Si un día hay muchas inscripciones,
  la rotación puede topar el límite y detenerse; continúa al día siguiente.
- **Bajas antiguas de Broadcast:** quien se dio de baja del Broadcast de
  Resend no está marcado en Supabase y volvería a recibir. Antes de activar,
  conviene exportar los `unsubscribed` de la audiencia de Resend y marcarlos
  en `weekly_jobs_unsubscribed_at`.
