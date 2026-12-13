import type { Pool } from "pg";
import type { SessionIdentity } from "../auth/repository.js";
import { withTenantTransaction } from "../database/client.js";
import { assertAllowedKeys } from "../domain/validation.js";
import { HttpError } from "../http/errors.js";
import { actorName, optionalTextValue } from "../workspace/common.js";
import { validateImageBody } from "./images.js";
import type { PortalIdentity } from "./service.js";

const KINDS = ["missing", "quality", "other"] as const;
export type IncidentKind = (typeof KINDS)[number];
const MAX_PER_DAY = 10;

export const KIND_TEXT: Record<IncidentKind, string> = { missing: "Falta mercancía", quality: "Problema de calidad", other: "Otro" };

export interface IncidentInput {
  deliveryNoteId: string;
  kind: IncidentKind;
  note: string;
  photo: { contentType: string; data: Buffer } | null;
}

export interface IncidentView {
  id: string;
  deliveryNoteId: string;
  deliveryNoteLabel: string;
  kind: IncidentKind;
  note: string;
  hasPhoto: boolean;
  status: "open" | "resolved";
  response: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminIncidentView extends IncidentView {
  contactName: string;
  resolvedByName: string | null;
}

export interface IncidentNotifier {
  newIncident(summary: { contactName: string; deliveryNote: string; kind: string; note: string }): Promise<void>;
}

export function validateIncident(body: Record<string, unknown>): IncidentInput {
  assertAllowedKeys(body, ["deliveryNoteId", "kind", "note", "photo"]);
  if (typeof body.deliveryNoteId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.deliveryNoteId)) throw new HttpError("invalid_request", 400);
  if (typeof body.kind !== "string" || !(KINDS as readonly string[]).includes(body.kind)) throw new HttpError("invalid_request", 400);
  const note = optionalTextValue(body.note, 1000);
  if (!note) throw new HttpError("invalid_request", 400);
  let photo: IncidentInput["photo"] = null;
  if (body.photo !== undefined && body.photo !== null) {
    if (typeof body.photo !== "object" || Array.isArray(body.photo)) throw new HttpError("invalid_request", 400);
    photo = validateImageBody(body.photo as Record<string, unknown>);
  }
  return { deliveryNoteId: body.deliveryNoteId, kind: body.kind as IncidentKind, note, photo };
}

const SELECT = `select i.id, i.delivery_note_id "deliveryNoteId", n.series || '-' || n.number "deliveryNoteLabel", i.kind, i.note,
                       i.photo is not null "hasPhoto", i.status, i.response, i.created_at::text "createdAt", i.resolved_at::text "resolvedAt",
                       coalesce(c.trade_name, c.legal_name) "contactName", i.resolved_by_name "resolvedByName"
                  from portal_incidents i
                  join delivery_notes n on n.company_id = i.company_id and n.id = i.delivery_note_id
                  join contacts c on c.company_id = i.company_id and c.id = i.contact_id`;

export class PortalIncidentsService {
  constructor(private readonly pool: Pool, private readonly notifier?: IncidentNotifier) {}

  private tenant(identity: PortalIdentity) {
    return { companyId: identity.companyId, userId: identity.accountId };
  }

  async create(identity: PortalIdentity, input: IncidentInput): Promise<IncidentView> {
    const view = await withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const note = await client.query<{ label: string }>(
        "select series || '-' || number label from delivery_notes where id = $1 and contact_id = $2 and status in ('issued', 'invoiced')",
        [input.deliveryNoteId, identity.contactId],
      );
      if (!note.rowCount) throw new HttpError("not_found", 404);
      const recent = await client.query<{ n: number }>("select count(*)::int n from portal_incidents where account_id = $1 and created_at > now() - interval '24 hours'", [identity.accountId]);
      if ((recent.rows[0]?.n ?? 0) >= MAX_PER_DAY) throw new HttpError("portal_too_many_orders", 429);
      const created = await client.query<{ id: string }>(
        `insert into portal_incidents(company_id, account_id, contact_id, delivery_note_id, kind, note, photo_type, photo)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [identity.companyId, identity.accountId, identity.contactId, input.deliveryNoteId, input.kind, input.note, input.photo?.contentType ?? null, input.photo?.data ?? null],
      );
      return (await client.query<AdminIncidentView>(`${SELECT} where i.id = $1`, [created.rows[0]!.id])).rows[0]!;
    });
    void this.notifier?.newIncident({ contactName: view.contactName, deliveryNote: view.deliveryNoteLabel, kind: KIND_TEXT[view.kind], note: view.note }).catch(() => undefined);
    const { contactName: _c, resolvedByName: _r, ...client } = view;
    return client;
  }

  async listForClient(identity: PortalIdentity): Promise<IncidentView[]> {
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) =>
      (await client.query<AdminIncidentView>(`${SELECT} where i.account_id = $1 order by i.created_at desc limit 100`, [identity.accountId])).rows
        .map(({ contactName: _c, resolvedByName: _r, ...row }) => row));
  }

  async photoForClient(identity: PortalIdentity, id: string): Promise<{ contentType: string; data: Buffer }> {
    return withTenantTransaction(this.pool, this.tenant(identity), async (client) => {
      const found = await client.query<{ photo_type: string; photo: Buffer }>("select photo_type, photo from portal_incidents where id = $1 and account_id = $2 and photo is not null", [id, identity.accountId]);
      if (!found.rowCount) throw new HttpError("not_found", 404);
      return { contentType: found.rows[0]!.photo_type, data: found.rows[0]!.photo };
    });
  }

  // ── Equipo ────────────────────────────────────────────────────────────────
  async adminList(identity: SessionIdentity, status: string): Promise<AdminIncidentView[]> {
    return withTenantTransaction(this.pool, identity, async (client) =>
      (await client.query<AdminIncidentView>(
        `${SELECT} ${status === "all" ? "" : "where i.status = $1"} order by i.created_at desc limit 100`,
        status === "all" ? [] : [status === "resolved" ? "resolved" : "open"],
      )).rows);
  }

  async openCount(identity: SessionIdentity): Promise<{ open: number }> {
    return withTenantTransaction(this.pool, identity, async (client) => ({
      open: (await client.query<{ n: number }>("select count(*)::int n from portal_incidents where status = 'open'")).rows[0]?.n ?? 0,
    }));
  }

  async adminPhoto(identity: SessionIdentity, id: string): Promise<{ contentType: string; data: Buffer }> {
    return withTenantTransaction(this.pool, identity, async (client) => {
      const found = await client.query<{ photo_type: string; photo: Buffer }>("select photo_type, photo from portal_incidents where id = $1 and photo is not null", [id]);
      if (!found.rowCount) throw new HttpError("not_found", 404);
      return { contentType: found.rows[0]!.photo_type, data: found.rows[0]!.photo };
    });
  }

  async resolve(identity: SessionIdentity, id: string, response: unknown): Promise<AdminIncidentView> {
    const text = optionalTextValue(response, 1000) ?? null;
    return withTenantTransaction(this.pool, identity, async (client) => {
      const result = await client.query(
        "update portal_incidents set status = 'resolved', response = $2, resolved_at = now(), resolved_by_name = $3 where id = $1 and status = 'open'",
        [id, text, actorName(identity)],
      );
      if (!result.rowCount) throw new HttpError("conflict", 409);
      return (await client.query<AdminIncidentView>(`${SELECT} where i.id = $1`, [id])).rows[0]!;
    });
  }
}
