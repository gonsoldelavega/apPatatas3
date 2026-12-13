-- Portal: datos para que el cliente pague (titular, IBAN, Bizum, instrucciones). Una fila por empresa. Migración aditiva.
create table portal_payment_info (
  company_id uuid primary key references companies(id) on delete cascade,
  holder text not null check (char_length(holder) between 1 and 120),
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$'),
  bank text check (bank is null or char_length(bank) <= 80),
  bizum_phone text check (bizum_phone is null or bizum_phone ~ '^[0-9+ ]{9,16}$'),
  instructions text check (instructions is null or char_length(instructions) <= 500),
  updated_at timestamptz not null default now()
);
alter table portal_payment_info owner to factupapa_migrator;
alter table portal_payment_info enable row level security;
alter table portal_payment_info force row level security;
create policy portal_payment_info_tenant_isolation on portal_payment_info for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, update on portal_payment_info to factupapa_api;
