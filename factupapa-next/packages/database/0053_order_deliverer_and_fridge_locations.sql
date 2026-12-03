-- Pedidos: quién los reparte (Irene o Roberto). Nevera: dos ubicaciones (local y garaje).
-- Migración aditiva: columnas nuevas con valor por defecto; las neveras que ya había se quedan como «local».

alter table public.customer_orders
  add column deliverer text
    check (deliverer is null or char_length(deliverer) between 1 and 60);

alter table public.fridge_stock
  add column location text not null default 'local'
    check (location in ('local', 'garage'));
alter table public.fridge_stock drop constraint fridge_stock_pkey;
alter table public.fridge_stock add primary key (company_id, product_id, location);
