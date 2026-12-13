-- Portal de pedidos, segunda tanda: horario libre (de/hasta), precio por kg, productos "a consultar"
-- y cambio de usuario/contraseña por el propio cliente. Migración aditiva: solo columnas nuevas con valor por defecto.
alter table portal_orders
  add column delivery_from time,
  add column delivery_to time,
  add constraint portal_orders_delivery_window_check
    check ((delivery_from is null and delivery_to is null) or (delivery_from is not null and delivery_to is not null and delivery_from < delivery_to));

alter table portal_order_lines
  add column price_on_request boolean not null default false,
  add column price_per_kg numeric(14, 4),
  add column kg_per_unit numeric(8, 3);

alter table portal_accounts
  add column credentials_changed_at timestamptz;
