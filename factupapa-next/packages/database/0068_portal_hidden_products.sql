-- Portal: productos que el equipo oculta a los clientes (p. ej. artículos internos). Migración aditiva: una tabla nueva.
create table portal_hidden_products (
  company_id uuid not null references companies(id) on delete cascade,
  product_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (company_id, product_id),
  foreign key (company_id, product_id) references products(company_id, id)
);
alter table portal_hidden_products owner to factupapa_migrator;
alter table portal_hidden_products enable row level security;
alter table portal_hidden_products force row level security;
create policy portal_hidden_products_tenant_isolation on portal_hidden_products for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, delete on portal_hidden_products to factupapa_api;
