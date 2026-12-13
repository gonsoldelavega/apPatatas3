-- Portal de pedidos, tanda 3: incidencias que el cliente comunica sobre un albarán (falta mercancía, calidad…),
-- con foto opcional, y respuesta del equipo. Migración aditiva: una tabla nueva.
create table portal_incidents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  account_id uuid not null,
  contact_id uuid not null,
  delivery_note_id uuid not null,
  kind text not null check (kind in ('missing', 'quality', 'other')),
  note text not null check (char_length(note) between 1 and 1000),
  photo_type text check (photo_type in ('image/jpeg', 'image/png', 'image/webp')),
  photo bytea check (photo is null or octet_length(photo) between 100 and 300000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  response text check (response is null or char_length(response) <= 1000),
  resolved_at timestamptz,
  resolved_by_name text,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  check ((photo is null) = (photo_type is null)),
  foreign key (company_id, account_id) references portal_accounts(company_id, id),
  foreign key (company_id, contact_id) references contacts(company_id, id),
  foreign key (company_id, delivery_note_id) references delivery_notes(company_id, id)
);
create index portal_incidents_open_idx on portal_incidents (company_id, status, created_at desc);
create index portal_incidents_account_idx on portal_incidents (company_id, account_id, created_at desc);
alter table portal_incidents owner to factupapa_migrator;
alter table portal_incidents enable row level security;
alter table portal_incidents force row level security;
create policy portal_incidents_tenant_isolation on portal_incidents for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, update on portal_incidents to factupapa_api;
