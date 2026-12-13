export class HttpError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_mapping"
      | "missing_required_mapping"
      | "forbidden"
      | "not_found"
      | "conflict"
      | "invoice_number_conflict"
      | "invoice_total_below_paid"
      | "delivery_note_requires_line"
      | "delivery_note_invoiced"
      | "payload_too_large"
      | "purchase_registry_not_configured"
      | "storage_not_configured"
      | "purchase_registry_unavailable"
      | "purchase_registry_invalid"
      | "gmail_not_connected"
      | "gmail_recipient_missing"
      | "gmail_reauthorization_required"
      | "gmail_send_failed"
      | "gmail_purchase_sync_external_organizer"
      | "team_limit_reached"
      | "team_member_exists"
      | "team_owner_protected"
      | "portal_invalid_credentials"
      | "portal_unauthorized"
      | "portal_too_many_attempts"
      | "portal_too_many_orders"
      | "portal_date_not_allowed"
      | "portal_product_unavailable"
      | "portal_below_minimum"
      | "portal_wrong_password"
      | "portal_username_taken"
      | "portal_account_locked",
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 502 | 503,
  ) {
    super(code);
  }
}

export function isPostgresUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}