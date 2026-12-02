-- Tipo de factura según su periodo: única, semanal, quincenal o mensual.
-- Migración aditiva: columna nueva (null en las facturas anteriores, que siguen mostrándose como hasta ahora),
-- los clientes pueden tener por defecto semanal o mensual, y la función de inmutabilidad (copia de 0034) deja
-- cambiar el tipo en una factura emitida igual que ya se pueden corregir sus fechas de periodo.
alter table public.invoices
  add column period_kind text,
  add constraint invoices_period_kind_check
    check (period_kind is null or period_kind in ('single', 'weekly', 'fortnightly', 'monthly'));

alter table public.contacts drop constraint contacts_invoice_period_mode_check;
alter table public.contacts
  add constraint contacts_invoice_period_mode_check
    check (invoice_period_mode in ('manual', 'weekly', 'fortnightly', 'monthly'));

create or replace function public.enforce_sales_document_immutability()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
begin
  if tg_op = 'DELETE' then
    -- Un albarán nunca facturado (ni siquiera con vínculos liberados) se puede borrar.
    if tg_table_name = 'delivery_notes'
       and old.status in ('draft', 'issued', 'cancelled')
       and not exists (
         select 1 from public.invoice_delivery_notes as link
         where link.company_id = old.company_id and link.delivery_note_id = old.id
       ) then
      return old;
    end if;
    if old.status <> 'draft' then
      raise exception 'A non-draft sales document is immutable' using errcode = '55000';
    end if;
    return old;
  end if;

  if tg_table_name = 'invoices' then
    if old.status = 'draft' and new.status = 'draft' then return new; end if;

    if old.status = 'draft'
       and new.status = 'issued'
       and new.number is not null
       and new.issued_at is not null
       and new.cancelled_at is null
       and (to_jsonb(new) - array['number', 'status', 'issued_at', 'updated_at'])
           = (to_jsonb(old) - array['number', 'status', 'issued_at', 'updated_at']) then
      return new;
    end if;

    if old.status = 'issued'
       and new.status = 'issued'
       and (to_jsonb(new) - array[
         'contact_id', 'contact_legal_name', 'contact_tax_id', 'contact_address',
         'series', 'issue_date', 'due_date', 'notes', 'operation_start_date',
         'operation_end_date', 'period_kind', 'delivery_dates', 'payment_terms',
         'general_information', 'subtotal', 'tax_total', 'total', 'updated_at'
       ]) = (to_jsonb(old) - array[
         'contact_id', 'contact_legal_name', 'contact_tax_id', 'contact_address',
         'series', 'issue_date', 'due_date', 'notes', 'operation_start_date',
         'operation_end_date', 'period_kind', 'delivery_dates', 'payment_terms',
         'general_information', 'subtotal', 'tax_total', 'total', 'updated_at'
       ]) then
      return new;
    end if;

    if old.status = 'issued'
       and new.status = 'cancelled'
       and current_user = 'factupapa_migrator'
       and new.cancelled_at is not null
       and not exists (
         select 1 from public.invoice_delivery_notes as link
         where link.company_id = old.company_id and link.invoice_id = old.id
           and link.released_at is null
       )
       and (to_jsonb(new) - array['status', 'cancelled_at', 'updated_at'])
           = (to_jsonb(old) - array['status', 'cancelled_at', 'updated_at']) then
      return new;
    end if;
  elsif tg_table_name = 'delivery_notes' then
    if old.status = 'draft' and new.status = 'draft' then return new; end if;
    if old.status = 'draft' and new.status = 'issued'
       and new.number is not null and new.issued_at is not null and new.cancelled_at is null
       and (to_jsonb(new) - array['number', 'status', 'issued_at', 'updated_at'])
           = (to_jsonb(old) - array['number', 'status', 'issued_at', 'updated_at']) then return new; end if;
    -- Corrección de un albarán emitido: solo fecha, notas e importes.
    -- El número, la serie, el cliente y el estado no cambian.
    if old.status = 'issued' and new.status = 'issued'
       and (to_jsonb(new) - array['issue_date', 'notes', 'subtotal', 'tax_total', 'total', 'updated_at'])
           = (to_jsonb(old) - array['issue_date', 'notes', 'subtotal', 'tax_total', 'total', 'updated_at']) then
      return new;
    end if;
    if old.status = 'issued' and new.status = 'invoiced'
       and exists (select 1 from public.invoice_delivery_notes as link where link.company_id=old.company_id and link.delivery_note_id=old.id and link.released_at is null)
       and (to_jsonb(new)-array['status','updated_at'])=(to_jsonb(old)-array['status','updated_at']) then return new; end if;
    if old.status = 'invoiced' and new.status = 'issued' and current_user='factupapa_migrator'
       and not exists (select 1 from public.invoice_delivery_notes as link where link.company_id=old.company_id and link.delivery_note_id=old.id and link.released_at is null)
       and (to_jsonb(new)-array['status','updated_at'])=(to_jsonb(old)-array['status','updated_at']) then return new; end if;
    if old.status = 'issued' and new.status = 'cancelled' and new.cancelled_at is not null
       and not exists (select 1 from public.invoice_delivery_notes as link where link.company_id=old.company_id and link.delivery_note_id=old.id and link.released_at is null)
       and (to_jsonb(new)-array['status','cancelled_at','updated_at'])=(to_jsonb(old)-array['status','cancelled_at','updated_at']) then return new; end if;
  end if;

  raise exception 'Invalid or immutable sales document transition' using errcode = '55000';
end
$function$;
