-- Pedidos: motivo opcional al corregir lo hecho de una línea (p. ej. «se la llevó otro bar», «muestra»).
-- Migración aditiva: columna nueva sin valor por defecto obligatorio.

alter table public.customer_order_progress
  add column note text check (note is null or char_length(note) <= 120);
