-- Seguridad Flexori 2026-12-29 — REVISAR ANTES DE EJECUTAR en Supabase SQL Editor.
-- Cierra la lectura anónima de waitlist/learn_progress y la auto-aprobación.
-- La service_role (funciones /api/*) salta RLS: el panel admin y los correos
-- siguen funcionando por servidor. Haz copia de las políticas actuales antes:
--   select * from pg_policies where schemaname='public';
-- Ejecuta por bloques y prueba: home, Score, registro, dashboard, admin, talent.

begin;

-- Borrar políticas existentes de las tablas afectadas (se recrean abajo).
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('waitlist','learn_progress','job_postings',
                               'service_profiles','ambassadors','referrals',
                               'employability_scores','subscribers')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

alter table public.waitlist enable row level security;
alter table public.learn_progress enable row level security;
alter table public.job_postings enable row level security;
alter table public.service_profiles enable row level security;
alter table public.ambassadors enable row level security;
alter table public.referrals enable row level security;
alter table public.employability_scores enable row level security;
alter table public.subscribers enable row level security;

-- waitlist: anon solo inserta (Score/registro); cada usuario lee/edita lo suyo.
create policy waitlist_insert_anon on public.waitlist
  for insert to anon, authenticated with check (email is not null);
create policy waitlist_select_own on public.waitlist
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));
create policy waitlist_update_own on public.waitlist
  for update to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')))
  with check (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));

-- learn_progress: solo el propietario autenticado.
create policy learn_own on public.learn_progress
  for all to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')))
  with check (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));

-- job_postings: lectura pública solo de aprobadas; inserción anónima en pending.
create policy jobs_select_approved on public.job_postings
  for select to anon, authenticated using (status = 'approved');
create policy jobs_insert_anon on public.job_postings
  for insert to anon, authenticated with check (coalesce(status,'pending') = 'pending');
-- El email del empleador no debe ser legible por anon (revisar columnas reales):
-- revoke select on public.job_postings from anon;
-- grant select (id, company, title, type, salary, location, description, url,
--               submitted_at, lang, status, created_at) on public.job_postings to anon;

-- service_profiles: lectura pública de aprobados; el dueño crea/edita lo suyo.
create policy services_select_approved on public.service_profiles
  for select to anon, authenticated using (status = 'approved');
create policy services_select_own on public.service_profiles
  for select to authenticated using (user_id = auth.uid());
create policy services_insert_own on public.service_profiles
  for insert to authenticated
  with check (user_id = auth.uid() and coalesce(status,'pending') = 'pending');
create policy services_update_own on public.service_profiles
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and coalesce(status,'pending') = 'pending');

-- ambassadors/referrals: inserción pública, lectura solo servidor (admin-data).
create policy ambassadors_insert on public.ambassadors
  for insert to anon, authenticated with check (coalesce(status,'pending') = 'pending');
create policy ambassadors_select_own on public.ambassadors
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));
create policy referrals_insert on public.referrals
  for insert to anon, authenticated with check (true);

-- employability_scores: inserción del Score; lectura solo del propietario.
create policy scores_insert on public.employability_scores
  for insert to anon, authenticated with check (email is not null);
create policy scores_select_own on public.employability_scores
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));

-- subscribers: sin acceso desde el navegador (plan vía /api/my-account).
-- (Sin políticas = denegado para anon/authenticated; service_role sigue entrando.)

-- Forzar estados en servidor: nadie se auto-aprueba desde el cliente.
create or replace function public.flexori_force_pending()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    new.status := 'pending';
  end if;
  return new;
end $$;

drop trigger if exists trg_jobs_pending on public.job_postings;
create trigger trg_jobs_pending before insert on public.job_postings
  for each row execute function public.flexori_force_pending();
drop trigger if exists trg_services_pending on public.service_profiles;
create trigger trg_services_pending before insert or update on public.service_profiles
  for each row execute function public.flexori_force_pending();
drop trigger if exists trg_ambassadors_pending on public.ambassadors;
create trigger trg_ambassadors_pending before insert on public.ambassadors
  for each row execute function public.flexori_force_pending();

commit;

-- Bucket cvs (panel Supabase → Storage): pasarlo a PRIVADO y crear políticas
-- de subida solo para el propietario (ruta {user_id}/...), tipos pdf/doc/docx
-- y máx. 5 MB. Las URLs públicas actuales dejarán de funcionar: hay que
-- generar URLs firmadas en servidor antes de cerrar el bucket.
