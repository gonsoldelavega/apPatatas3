import type { Pool } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { withTenantTransaction } from "../database/client.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError } from "../http/errors.js";
import { optionalTextValue } from "../workspace/common.js";
import type { PortalIdentity } from "./service.js";

export interface PaymentInfo {
  holder: string;
  iban: string;
  ibanFormatted: string;
  bank: string | null;
  bizumPhone: string | null;
  instructions: string | null;
}

/** Valida un IBAN (estructura + dígitos de control mod 97). Devuelve el IBAN sin espacios y en mayúsculas. */
export function normalizeIban(raw: string): string {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(iban)) throw new HttpError("invalid_request", 400);
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const digits = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  if (remainder !== 1) throw new HttpError("invalid_request", 400);
  return iban;
}

export const formatIban = (iban: string): string => iban.replace(/(.{4})/g, "$1 ").trim();

export function validatePaymentInfo(body: Record<string, unknown>): { holder: string; iban: string; bank: string | null; bizumPhone: string | null; instructions: string | null } {
  assertAllowedKeys(body, ["holder", "iban", "bank", "bizumPhone", "instructions"]);
  const holder = optionalTextValue(body.holder, 120);
  if (!holder || typeof body.iban !== "string") throw new HttpError("invalid_request", 400);
  const bizumPhone = optionalTextValue(body.bizumPhone, 16);
  if (bizumPhone && !/^[0-9+ ]{9,16}$/.test(bizumPhone)) throw new HttpError("invalid_request", 400);
  return {
    holder,
    iban: normalizeIban(body.iban),
    bank: optionalTextValue(body.bank, 80) ?? null,
    bizumPhone: bizumPhone ?? null,
    instructions: optionalTextValue(body.instructions, 500) ?? null,
  };
}

interface Row { holder: string; iban: string; bank: string | null; bizum_phone: string | null; instructions: string | null }
const toView = (row: Row): PaymentInfo => ({ holder: row.holder, iban: row.iban, ibanFormatted: formatIban(row.iban), bank: row.bank, bizumPhone: row.bizum_phone, instructions: row.instructions });

export class PortalPaymentInfoService {
  constructor(private readonly pool: Pool) {}

  private async read(companyId: string, userId: string): Promise<PaymentInfo | null> {
    return withTenantTransaction(this.pool, { companyId, userId }, async (client) => {
      const found = await client.query<Row>("select holder, iban, bank, bizum_phone, instructions from portal_payment_info where company_id = $1", [companyId]);
      return found.rowCount ? toView(found.rows[0]!) : null;
    });
  }

  forClient(identity: PortalIdentity): Promise<PaymentInfo | null> {
    return this.read(identity.companyId, identity.accountId);
  }

  get(identity: SessionIdentity): Promise<PaymentInfo | null> {
    return this.read(identity.companyId, identity.userId);
  }

  async save(identity: SessionIdentity, input: ReturnType<typeof validatePaymentInfo>): Promise<PaymentInfo> {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const saved = await client.query<Row>(
        `insert into portal_payment_info(company_id, holder, iban, bank, bizum_phone, instructions)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (company_id) do update set holder = excluded.holder, iban = excluded.iban, bank = excluded.bank,
           bizum_phone = excluded.bizum_phone, instructions = excluded.instructions, updated_at = now()
         returning holder, iban, bank, bizum_phone, instructions`,
        [identity.companyId, input.holder, input.iban, input.bank, input.bizumPhone, input.instructions],
      );
      return toView(saved.rows[0]!);
    });
  }
}
