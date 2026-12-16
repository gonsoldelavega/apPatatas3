import { apiClient } from "./client";
import type { Deliverer } from "./workspace";

export interface PortalAdminOrder {
  id: string;
  contactId: string;
  contactName: string;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  deliveryDate: string;
  timeText: string;
  wantsInvoice: boolean;
  notes: string | null;
  rejectReason: string | null;
  total: string;
  createdAt: string;
  lines: Array<{ description: string; unit: string; quantity: string; unitPrice: string; lineSubtotal: string; priceOnRequest?: boolean }>;
}

export interface PortalAccount {
  contactId: string;
  username: string;
  isActive: boolean;
  cutoffTime: string;
  minOrder: string;
  lastLoginAt: string | null;
  /** Solo viene al crear el acceso o al restablecer la contraseña. */
  password?: string;
}

export interface PortalAdminIncident {
  id: string;
  contactName: string;
  deliveryNoteLabel: string;
  kind: "missing" | "quality" | "other";
  note: string;
  hasPhoto: boolean;
  status: "open" | "resolved";
  response: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string | null;
}

export interface PaymentInfoInput { holder: string; iban: string; bank?: string; bizumPhone?: string; instructions?: string }
export interface PaymentInfoView { holder: string; iban: string; ibanFormatted: string; bank: string | null; bizumPhone: string | null; instructions: string | null }

const json = (value: unknown) => JSON.stringify(value);

export const portalAdminApi = {
  orders: (status: "pending" | "confirmed" | "rejected" | "all" = "pending") =>
    apiClient.request<{ items: PortalAdminOrder[] }>(`/portal-admin/orders?status=${status}`),
  count: () => apiClient.request<{ pending: number }>("/portal-admin/orders/count"),
  confirm: (id: string, deliverer?: Deliverer | null) =>
    apiClient.request<PortalAdminOrder>(`/portal-admin/orders/${id}/confirm`, { method: "POST", body: json(deliverer ? { deliverer } : {}) }),
  reject: (id: string, reason: string) =>
    apiClient.request<PortalAdminOrder>(`/portal-admin/orders/${id}/reject`, { method: "POST", body: json({ reason }) }),
  incidents: (status: "open" | "resolved" | "all" = "open") => apiClient.request<{ items: PortalAdminIncident[] }>(`/portal-admin/incidents?status=${status}`),
  paymentInfo: () => apiClient.request<{ info: PaymentInfoView | null }>("/portal-admin/payment-info"),
  savePaymentInfo: (input: PaymentInfoInput) => apiClient.request<{ info: PaymentInfoView }>("/portal-admin/payment-info", { method: "PUT", body: json(input) }),
  incidentCount: () => apiClient.request<{ open: number }>("/portal-admin/incidents/count"),
  resolveIncident: (id: string, response: string) =>
    apiClient.request<PortalAdminIncident>(`/portal-admin/incidents/${id}/resolve`, { method: "POST", body: json({ response }) }),
  availability: () => apiClient.request<{ items: Array<{ productId: string; name: string; unavailable: boolean; hidden: boolean; hasImage: boolean }> }>("/portal-admin/availability"),
  setAvailable: (productId: string, available: boolean) =>
    apiClient.request<{ ok: boolean }>(`/portal-admin/products/${productId}/availability`, { method: "PUT", body: json({ available }) }),
  setVisible: (productId: string, visible: boolean) =>
    apiClient.request<{ ok: boolean }>(`/portal-admin/products/${productId}/visibility`, { method: "PUT", body: json({ visible }) }),
  setImage: (productId: string, data: string) =>
    apiClient.request<{ ok: boolean }>(`/portal-admin/products/${productId}/image`, { method: "PUT", body: json({ contentType: "image/jpeg", data }) }),
  removeImage: (productId: string) => apiClient.request<{ ok: boolean }>(`/portal-admin/products/${productId}/image`, { method: "DELETE" }),
  account: (contactId: string) => apiClient.request<{ account: PortalAccount | null }>(`/portal-admin/contacts/${contactId}/account`),
  saveAccount: (contactId: string, patch: { cutoffTime?: string; isActive?: boolean; resetPassword?: boolean; minOrder?: number }) =>
    apiClient.request<PortalAccount>(`/portal-admin/contacts/${contactId}/account`, { method: "PUT", body: json(patch) }),
};

export const SLOT_TEXT: Record<string, string> = {
  "07-09": "7–9", "09-11": "9–11", "11-13": "11–13", "13-15": "13–15", "15-18": "15–18",
};
