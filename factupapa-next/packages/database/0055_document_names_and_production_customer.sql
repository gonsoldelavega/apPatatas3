-- Nombre corto para facturas y albaranes (solo en el PDF; la app sigue mostrando el nombre completo) y
-- cliente opcional en cada producción registrada.
-- Migración aditiva: dos columnas nuevas, ambas opcionales.

alter table public.products
  add column document_name text
    check (document_name is null or char_length(btrim(document_name)) between 1 and 40);

alter table public.production_runs
  add column contact_id uuid,
  add constraint production_runs_contact_fk
    foreign key (company_id, contact_id) references public.contacts(company_id, id);

-- Nombre de quien creó un documento. `users` está aislado por RLS (cada persona solo ve su fila), así que
-- se expone solo el nombre y solo de miembros de la empresa de la sesión.
create function public.member_display_name(p_user_id uuid)
returns text
language sql
security definer
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select user_account.display_name
  from public.users as user_account
  join public.memberships as membership on membership.user_id = user_account.id
  where user_account.id = p_user_id
    and membership.company_id = nullif(current_setting('app.current_company_id', true), '')::uuid
$$;

alter function public.member_display_name(uuid) owner to factupapa_migrator;
revoke all on function public.member_display_name(uuid) from public;
grant execute on function public.member_display_name(uuid) to factupapa_api;
