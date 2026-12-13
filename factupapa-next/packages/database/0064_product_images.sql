-- Fotos de producto para el portal de pedidos (una por producto, ya reducida en el navegador). Migración aditiva.
create table product_images (
  company_id uuid not null references companies(id) on delete cascade,
  product_id uuid not null,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  data bytea not null check (octet_length(data) between 100 and 300000),
  updated_at timestamptz not null default now(),
  primary key (company_id, product_id),
  foreign key (company_id, product_id) references products(company_id, id)
);
alter table product_images owner to factupapa_migrator;
alter table product_images enable row level security;
alter table product_images force row level security;
create policy product_images_tenant_isolation on product_images for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, update, delete on product_images to factupapa_api;
