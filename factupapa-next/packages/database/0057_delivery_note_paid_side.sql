-- Al cobrar un albarán se elige qué núcleo lo cobró y se anota solo el ingreso en Cuentas.
-- Migración aditiva: dos columnas opcionales.
alter table public.delivery_note_payments
  add column side text check (side is null or side in ('side_a', 'side_b'));
alter table public.shared_ledger_entries
  add column source_delivery_note_id uuid references public.delivery_notes(id) on delete set null;
create index shared_ledger_entries_delivery_note_idx
  on public.shared_ledger_entries (source_delivery_note_id) where source_delivery_note_id is not null;
