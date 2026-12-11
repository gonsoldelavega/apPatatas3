-- Pedido «hecho» (bolsas preparadas) no es lo mismo que «entregado»: se anota cuándo se entregó. Migración aditiva.
alter table customer_orders add column if not exists delivered_at timestamptz;
create index if not exists customer_orders_to_deliver_idx on customer_orders (company_id, due_date) where status = 'completed' and delivered_at is null;
