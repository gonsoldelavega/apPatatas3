import type { Pool } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { withTenantTransaction } from "../database/client.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { visibleProducts } from "./visibility.js";
import { HttpError } from "../http/errors.js";
import type { PortalIdentity } from "./service.js";

const MAX_BYTES = 300_000;
const TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Comprueba que los bytes son de verdad la imagen que dice el tipo (no se fía del nombre ni del tipo declarado). */
export function sniffImage(buffer: Buffer): (typeof TYPES)[number] | null {
  if (buffer.length > 12 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length > 12 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export function validateImageBody(body: Record<string, unknown>): { contentType: (typeof TYPES)[number]; data: Buffer } {
  assertAllowedKeys(body, ["contentType", "data"]);
  if (typeof body.data !== "string" || body.data.length > Math.ceil(MAX_BYTES * 1.4) + 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) throw new HttpError("invalid_request", 400);
  const data = Buffer.from(body.data, "base64");
  const real = sniffImage(data);
  if (!real || data.length > MAX_BYTES || body.contentType !== real) throw new HttpError("invalid_request", 400);
  return { contentType: real, data };
}

export class ProductImagesService {
  constructor(private readonly pool: Pool) {}

  async set(identity: SessionIdentity, productId: string, image: { contentType: string; data: Buffer }): Promise<void> {
    await withTenantTransaction(this.pool, identity, async (client) => {
      if (!(await client.query("select 1 from products where id = $1", [productId])).rowCount) throw new HttpError("not_found", 404);
      await client.query(
        `insert into product_images(company_id, product_id, content_type, data) values ($1, $2, $3, $4)
         on conflict (company_id, product_id) do update set content_type = excluded.content_type, data = excluded.data, updated_at = now()`,
        [identity.companyId, productId, image.contentType, image.data],
      );
    });
  }

  async remove(identity: SessionIdentity, productId: string): Promise<void> {
    await withTenantTransaction(this.pool, identity, (client) => client.query("delete from product_images where product_id = $1", [productId]));
  }

  /** Solo se sirve la foto de un producto que ese cliente tiene en su catálogo. */
  async forClient(identity: PortalIdentity, productId: string): Promise<{ contentType: string; data: Buffer }> {
    return withTenantTransaction(this.pool, { companyId: identity.companyId, userId: identity.accountId }, async (client) => {
      // Solo si el producto está en el catálogo de ese cliente.
      const visible = await visibleProducts<{ id: string; name: string; price: string | null }>(client, identity.contactId, "p.id, p.name, cpp.price::text price", [productId]);
      if (!visible.length) throw new HttpError("not_found", 404);
      const found = await client.query<{ content_type: string; data: Buffer }>("select content_type, data from product_images where product_id = $1", [productId]);
      const row = found.rows[0];
      if (!row) throw new HttpError("not_found", 404);
      return { contentType: row.content_type, data: row.data };
    });
  }
}
