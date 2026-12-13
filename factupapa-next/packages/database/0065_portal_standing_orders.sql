-- Portal de pedidos, tanda 2C: pedidos fijos semanales. El cliente deja una plantilla (día de la semana, horario y
-- productos) y el sistema crea cada semana un pedido "por confirmar" a nombre de ese cliente. Migración aditiva.
create table portal_standing_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  account_id uuid not null,
  contact_id uuid not null,
  -- Día de entrega (ISO: 1 = lunes … 7 = domingo).
  weekday smallint not null check (weekday between 1 and 7),
  delivery_from time not null,
  delivery_to time not null,
  wants_invoice boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 500),
  is_active boolean not null default true,
  -- Última fecha de entrega para la que ya se generó pedido (evita duplicados).
  last_generated_for date,
  created_at timestamptz not null default now(),
  unique (company_id, id),
  check (delivery_from < delivery_to),
  foreign key (company_id, account_id) references portal_accounts(company_id, id) on delete cascade,
  foreign key (company_id, contact_id) references contacts(company_id, id)
);
create index portal_standing_orders_account_idx on portal_standing_orders (company_id, account_id);

create table portal_standing_order_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  standing_id uuid not null,
  product_id uuid not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  foreign key (company_id, standing_id) references portal_standing_orders(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references products(company_id, id)
);
create index portal_standing_order_lines_idx on portal_standing_order_lines (company_id, standing_id);

do $standing$
declare
  t text;
begin
  foreach t in array array['portal_standing_orders', 'portal_standing_order_lines'] loop
    execute format('alter table public.%I owner to factupapa_migrator', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy %I on public.%I for all using (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid) with check (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
      t || '_tenant_isolation', t
    );
  end loop;
end
$standing$;
grant select, insert, update, delete on portal_standing_orders to factupapa_api;
grant select, insert, delete on portal_standing_order_lines to factupapa_api;

-- El generador diario recorre todas las empresas, así que necesita ver los pedidos fijos activos antes de
-- fijar una empresa: función con definer que solo devuelve lo imprescindible para crear el pedido.
create function portal_due_standing_orders()
returns table (
  standing_id uuid,
  account_id uuid,
  company_id uuid,
  contact_id uuid,
  contact_name text,
  cutoff_time time,
  weekday smallint,
  delivery_from time,
  delivery_to time,
  wants_invoice boolean,
  notes text,
  last_generated_for date,
  lines jsonb
)
language sql
security definer
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select s.id, s.account_id, s.company_id, s.contact_id, coalesce(c.trade_name, c.legal_name), a.cutoff_time,
         s.weekday, s.delivery_from, s.delivery_to, s.wants_invoice, s.notes, s.last_generated_for,
         coalesce((select jsonb_agg(jsonb_build_object('productId', l.product_id, 'quantity', l.quantity::text))
                     from public.portal_standing_order_lines l where l.company_id = s.company_id and l.standing_id = s.id), '[]'::jsonb)
    from public.portal_standing_orders s
    join public.portal_accounts a on a.company_id = s.company_id and a.id = s.account_id and a.is_active = true
    join public.contacts c on c.company_id = s.company_id and c.id = s.contact_id
   where s.is_active = true
$$;
alter function portal_due_standing_orders() owner to factupapa_migrator;
revoke all on function portal_due_standing_orders() from public;
grant execute on function portal_due_standing_orders() to factupapa_api;
