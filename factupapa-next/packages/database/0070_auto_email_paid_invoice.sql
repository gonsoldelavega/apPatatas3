-- Envío automático de la factura por correo al marcarla como pagada (opción por cliente, desactivada por defecto).
-- Aditiva: una columna y una tabla de registro que evita duplicados y deja constancia de cada envío.
alter table contacts add column auto_email_on_paid boolean not null default false;

create table invoice_paid_emails (
  invoice_id uuid primary key,
  company_id uuid not null references companies(id) on delete cascade,
  to_email text not null check (char_length(to_email) <= 320),
  status text not null check (status in ('sending', 'sent', 'failed')),
  message_id text,
  error text check (error is null or char_length(error) <= 200),
  attempted_at timestamptz not null default now(),
  sent_at timestamptz,
  foreign key (company_id, invoice_id) references invoices(company_id, id)
);
create index invoice_paid_emails_company_idx on invoice_paid_emails (company_id, attempted_at desc);
alter table invoice_paid_emails owner to factupapa_migrator;
alter table invoice_paid_emails enable row level security;
alter table invoice_paid_emails force row level security;
create policy invoice_paid_emails_tenant_isolation on invoice_paid_emails for all
  using (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid)
  with check (company_id = nullif(current_setting('app.current_company_id', true), '')::uuid);
grant select, insert, update on invoice_paid_emails to factupapa_api;
