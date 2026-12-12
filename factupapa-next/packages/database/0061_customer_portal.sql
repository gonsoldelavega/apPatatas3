-- Portal de pedidos para clientes: cada cliente entra con su usuario y contraseña, ve su catálogo
-- con SUS precios y envía pedidos que quedan "por confirmar" hasta que el equipo los acepta.
-- Migración aditiva: solo tablas y funciones nuevas. No toca tablas ni datos existentes.
-- Los pedidos del portal viven aparte de customer_orders: al confirmarlos se crea el pedido real,
-- así producción, stock y reparto no se ven afectados por pedidos sin confirmar.

create table portal_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  contact_id uuid not null,
  username text not null check (username ~ '^[a-z0-9][a-z0-9._-]{2,39}$'),
  password_hash text not null,
  is_active boolean not null default true,
  -- Hora límite (Madrid) para pedir para el día siguiente.
  cutoff_time time not null default '18:00',
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  unique (username),
  unique (company_id, contact_id),
  foreign key (company_id, contact_id) references contacts(company_id, id)
);

create table portal_sessions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  account_id uuid not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  foreign key (company_id, account_id) references portal_accounts(company_id, id) on delete cascade
);
create index portal_sessions_account_idx on portal_sessions (company_id, account_id);

create table portal_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  contact_id uuid not null,
  account_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'cancelled')),
  delivery_date date not null,
  -- Franjas de reparto que pide el cliente. Son orientativas, no una obligación.
  slots text[] not null default '{}' check (cardinality(slots) <= 5),
  wants_invoice boolean not null default true,
  notes text check (notes is null or char_length(notes) <= 1000),
  subtotal numeric(14, 2) not null default 0,
  tax_total numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 500),
  confirmed_order_id uuid,
  decided_at timestamptz,
  decided_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, contact_id) references contacts(company_id, id),
  foreign key (company_id, account_id) references portal_accounts(company_id, id),
  foreign key (company_id, confirmed_order_id) references customer_orders(company_id, id)
);
create index portal_orders_pending_idx on portal_orders (company_id, status, created_at desc);
create index portal_orders_contact_idx on portal_orders (company_id, contact_id, created_at desc);

create table portal_order_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  order_id uuid not null,
  position integer not null default 0,
  product_id uuid not null,
  description text not null check (char_length(description) between 1 and 200),
  unit text not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit_price numeric(14, 4) not null check (unit_price >= 0),
  tax_rate numeric(6, 3) not null,
  line_subtotal numeric(14, 2) not null,
  created_at timestamptz not null default now(),
  foreign key (company_id, order_id) references portal_orders(company_id, id) on delete cascade,
  foreign key (company_id, product_id) references products(company_id, id)
);
create index portal_order_lines_order_idx on portal_order_lines (company_id, order_id, position);

do $portal$
declare
  portal_table text;
begin
  foreach portal_table in array array['portal_accounts', 'portal_sessions', 'portal_orders', 'portal_order_lines'] loop
    execute format('alter table public.%I owner to factupapa_migrator', portal_table);
    execute format('alter table public.%I enable row level security', portal_table);
    execute format('alter table public.%I force row level security', portal_table);
    execute format(
      'create policy %I on public.%I for all using (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid) with check (company_id = nullif(current_setting(''app.current_company_id'', true), '''')::uuid)',
      portal_table || '_tenant_isolation', portal_table
    );
  end loop;
end
$portal$;

create trigger portal_accounts_set_updated_at before update on portal_accounts for each row execute function set_updated_at();
create trigger portal_orders_set_updated_at before update on portal_orders for each row execute function set_updated_at();

grant select, insert, update on portal_accounts to factupapa_api;
grant select, insert, update, delete on portal_sessions to factupapa_api;
grant select, insert, update on portal_orders to factupapa_api;
grant select, insert on portal_order_lines to factupapa_api;

-- Funciones de acceso previo al contexto de empresa (el cliente aún no sabe a qué empresa pertenece).
create function portal_lookup_account(p_username text)
returns table (
  account_id uuid,
  company_id uuid,
  contact_id uuid,
  password_hash text,
  is_active boolean,
  locked_until timestamptz,
  contact_name text
)
language sql
security definer
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select a.id, a.company_id, a.contact_id, a.password_hash, a.is_active, a.locked_until, coalesce(c.trade_name, c.legal_name)
  from public.portal_accounts a
  join public.contacts c on c.company_id = a.company_id and c.id = a.contact_id
  where a.username = p_username
  limit 1
$$;

create function portal_resolve_session(p_token_hash text)
returns table (
  account_id uuid,
  company_id uuid,
  contact_id uuid,
  contact_name text,
  cutoff_time time
)
language sql
security definer
stable
set search_path = pg_catalog, public, pg_temp
as $$
  select a.id, a.company_id, a.contact_id, coalesce(c.trade_name, c.legal_name), a.cutoff_time
  from public.portal_sessions s
  join public.portal_accounts a on a.company_id = s.company_id and a.id = s.account_id
  join public.contacts c on c.company_id = a.company_id and c.id = a.contact_id
  where s.token_hash = p_token_hash
    and s.expires_at > now()
    and a.is_active = true
  limit 1
$$;

-- Registra un intento de acceso: a los 5 fallos seguidos bloquea la cuenta 15 minutos.
create function portal_record_login(p_account_id uuid, p_success boolean)
returns void
language sql
security definer
volatile
set search_path = pg_catalog, public, pg_temp
as $$
  update public.portal_accounts
     set failed_attempts = case when p_success then 0 else failed_attempts + 1 end,
         locked_until = case
           when p_success then null
           when failed_attempts + 1 >= 5 then now() + interval '15 minutes'
           else locked_until
         end,
         last_login_at = case when p_success then now() else last_login_at end
   where id = p_account_id
$$;

alter function portal_lookup_account(text) owner to factupapa_migrator;
alter function portal_resolve_session(text) owner to factupapa_migrator;
alter function portal_record_login(uuid, boolean) owner to factupapa_migrator;
revoke all on function portal_lookup_account(text) from public;
revoke all on function portal_resolve_session(text) from public;
revoke all on function portal_record_login(uuid, boolean) from public;
grant execute on function portal_lookup_account(text) to factupapa_api;
grant execute on function portal_resolve_session(text) to factupapa_api;
grant execute on function portal_record_login(uuid, boolean) to factupapa_api;
