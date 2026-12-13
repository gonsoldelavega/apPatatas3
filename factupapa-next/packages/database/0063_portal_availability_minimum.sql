-- Portal de pedidos, tanda 2A: productos agotados (no disponibles para pedir) y pedido mínimo por cliente.
-- Migración aditiva: una tabla nueva y una columna con valor por defecto.
create table portal_unavailable (
  company_id uuid not null references companies(id) on delete cascade,
  product_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (company_id, product_id),
  foreign key (company_id, product_id) references products(company_id, id)
);
alter table portal_unavailable owner to factupapa_migrator;
alter table portal_unavailable enable row level security;
alter table portal_unavailable force row level security;
create policy portal_unavailable_tenant_isolation on portal_unavailable for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, delete on portal_unavailable to factupapa_api;

-- Importe mínimo del pedido (base imponible, sin IVA). 0 = sin mínimo.
alter table portal_accounts add column min_order numeric(10, 2) not null default 0 check (min_order >= 0);
