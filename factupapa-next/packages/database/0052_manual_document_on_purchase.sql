-- Adjuntar la foto o el PDF original a una compra registrada a mano.
-- La guarda de 0022 exigía que la automatización hubiera clasificado el documento como factura de proveedor;
-- al retirar la IA de la app, el archivo que sube la persona queda sin clasificar y la compra fallaba con
-- «Source document is not an eligible supplier invoice» (error 500 al guardar). Migración aditiva: solo
-- sustituye la función, con la excepción para los documentos archivados a mano.

create or replace function public.enforce_purchase_document_classification()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
declare
  document_row record;
  document_type text;
  eligible boolean;
  classification_confidence numeric;
begin
  if new.document_id is null then
    return new;
  end if;

  select d.kind, d.status, d.extracted_data
  into document_row
  from public.documents d
  where d.company_id = new.company_id and d.id = new.document_id;

  if not found then
    raise exception 'Purchase source document does not exist in this company'
      using errcode = '23503';
  end if;

  -- Documento que una persona subió a mano con «Registrar compra» (se archiva tal cual, sin clasificación
  -- automática): es ella quien lo asocia a su compra. Los documentos de la automatización (Gmail, extracción)
  -- siguen necesitando la clasificación elegible de abajo; un archivo reclasificado por la automatización deja
  -- de valer porque ya no está en estado «uploaded» con datos vacíos.
  if document_row.status = 'uploaded' and document_row.extracted_data = '{}'::jsonb then
    return new;
  end if;

  document_type := coalesce(document_row.extracted_data->>'documentType', 'unknown');
  eligible := case
    when coalesce(document_row.extracted_data->>'purchaseEligible', '') in ('true','false')
      then (document_row.extracted_data->>'purchaseEligible')::boolean
    else false
  end;
  classification_confidence := case
    when coalesce(document_row.extracted_data->>'classificationConfidence', '') ~ '^(0(\.[0-9]+)?|1(\.0+)?)$'
      then (document_row.extracted_data->>'classificationConfidence')::numeric
    else 0
  end;

  if document_type <> 'supplier_invoice'
     or eligible is not true
     or classification_confidence < 0.80
     or classification_confidence > 1 then
    raise exception 'Source document is not an eligible supplier invoice'
      using errcode = '23514',
            detail = format(
              'documentType=%s purchaseEligible=%s confidence=%s',
              document_type,
              eligible,
              classification_confidence
            );
  end if;

  return new;
end
$function$;

alter function public.enforce_purchase_document_classification() owner to factupapa_migrator;
