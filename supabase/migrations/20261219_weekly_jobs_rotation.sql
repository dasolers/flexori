-- Rotación gratuita por lotes del correo de empleos (weekly-jobs).
-- Ejecutar manualmente en Supabase → SQL Editor ANTES de activar el disparo
-- diario. No se ha ejecutado: este archivo es solo la migración preparada.
--
-- weekly_jobs_sent_at: última vez que la persona recibió el correo de empleos.
--   La rotación ordena por esta columna (nulos primero) para repartir el envío
--   entre toda la audiencia sin pasar el límite gratuito de Resend.
-- weekly_jobs_unsubscribed_at: baja del correo de empleos (enlace firmado en
--   cada correo, ver netlify/functions/unsubscribe-weekly.js).

alter table public.waitlist
  add column if not exists weekly_jobs_sent_at timestamptz,
  add column if not exists weekly_jobs_unsubscribed_at timestamptz;

create index if not exists waitlist_weekly_jobs_rotation_idx
  on public.waitlist (weekly_jobs_sent_at asc nulls first, created_at asc)
  where weekly_jobs_unsubscribed_at is null;
