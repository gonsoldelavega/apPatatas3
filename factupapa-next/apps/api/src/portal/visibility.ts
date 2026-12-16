import type { PoolClient } from "pg";
import { productRules } from "./rules.js";

/**
 * Qué productos puede ver y pedir un cliente del portal:
 *  - activos y no ocultados por el equipo;
 *  - las patatas (las que muestran precio) solo si tienen precio vigente asignado a ese cliente;
 *  - todo lo demás (ajo, cebolla, lechuga, limones, col…) va «a consultar»: no necesita precio asignado.
 */
export async function visibleProducts<Row extends { name: string; price: string | null }>(
  client: PoolClient,
  contactId: string,
  select: string,
  productIds?: string[],
): Promise<Row[]> {
  const result = await client.query<Row>(
    `select ${select}
       from products p
       left join contact_product_prices cpp
         on cpp.company_id = p.company_id and cpp.product_id = p.id and cpp.contact_id = $1
        and cpp.is_active = true and cpp.valid_from <= current_date
      where p.is_active = true
        and not exists(select 1 from portal_hidden_products h where h.company_id = p.company_id and h.product_id = p.id)
        ${productIds ? "and p.id = any($2::uuid[])" : ""}
      order by lower(p.name)`,
    productIds ? [contactId, productIds] : [contactId],
  );
  return result.rows.filter((row) => row.price !== null || productRules(row.name).priceOnRequest);
}
