-- Ingreso anotado en Cuentas al registrar el cobro de una factura: se enlaza con el cobro para poder retirarlo.
alter table public.shared_ledger_entries
  add column source_payment_id uuid references public.payments(id) on delete set null;
create index shared_ledger_entries_payment_idx
  on public.shared_ledger_entries (source_payment_id) where source_payment_id is not null;
