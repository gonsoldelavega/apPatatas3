-- Papelera de seguridad: cada fila que se borra de facturas, pagos, albaranes, contactos o productos
-- se copia (completa, en JSON) a deleted_records antes de desaparecer, para poder recuperarla.
-- Migración aditiva: una tabla nueva y disparadores BEFORE DELETE. No cambia ninguna consulta de la app.
-- La función es SECURITY DEFINER (la tabla pertenece a factupapa_migrator, con RLS activa pero no forzada),
-- de modo que el rol de la API NO puede insertar, modificar ni borrar la papelera: solo leer la de su empresa.
create table deleted_records (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  table_name text not null,
  row_id text,
  row_data jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by uuid
);
create index deleted_records_company_idx on deleted_records (company_id, deleted_at desc);
create index deleted_records_row_idx on deleted_records (table_name, row_id);
alter table deleted_records owner to factupapa_migrator;
alter table deleted_records enable row level security;
create policy deleted_records_tenant_read on deleted_records for select
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select on deleted_records to factupapa_api;

create function archive_deleted_row() returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  payload jsonb := to_jsonb(old);
  company uuid := nullif(payload ->> 'company_id', '')::uuid;
begin
  if company is not null then
    insert into deleted_records (company_id, table_name, row_id, row_data, deleted_by)
    values (company, tg_table_name, payload ->> 'id', payload,
            nullif(current_setting('app.current_user_id', true), '')::uuid);
  end if;
  return old;
end;
$$;
alter function archive_deleted_row() owner to factupapa_migrator;
revoke all on function archive_deleted_row() from public;

create trigger invoices_archive_delete before delete on invoices for each row execute function archive_deleted_row();
create trigger invoice_lines_archive_delete before delete on invoice_lines for each row execute function archive_deleted_row();
create trigger payments_archive_delete before delete on payments for each row execute function archive_deleted_row();
create trigger delivery_notes_archive_delete before delete on delivery_notes for each row execute function archive_deleted_row();
create trigger delivery_note_lines_archive_delete before delete on delivery_note_lines for each row execute function archive_deleted_row();
create trigger delivery_note_payments_archive_delete before delete on delivery_note_payments for each row execute function archive_deleted_row();
create trigger contacts_archive_delete before delete on contacts for each row execute function archive_deleted_row();
create trigger products_archive_delete before delete on products for each row execute function archive_deleted_row();
