-- Albarán cobrado (sin factura): una fila por albarán marcado como pagado.
-- Tabla aparte para no tocar el disparador que protege los albaranes emitidos. Migración aditiva.
create table public.delivery_note_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  delivery_note_id uuid not null,
  amount numeric(14, 2) not null check (amount >= 0),
  paid_at timestamptz not null default now(),
  paid_by_user_id uuid not null,
  unique (company_id, delivery_note_id),
  foreign key (company_id, delivery_note_id) references public.delivery_notes(company_id, id) on delete cascade,
  foreign key (company_id, paid_by_user_id) references public.memberships(company_id, user_id)
);

alter table public.delivery_note_payments owner to factupapa_migrator;
alter table public.delivery_note_payments enable row level security;
alter table public.delivery_note_payments force row level security;
create policy delivery_note_payments_tenant_isolation on public.delivery_note_payments
  for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, delete on public.delivery_note_payments to factupapa_api;
