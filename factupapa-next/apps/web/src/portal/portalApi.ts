import { apiClient } from "../api/client";

const TOKEN_KEY = "factupapa_portal_token";

export class PortalApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export const portalSession = {
  get(): string | null {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set(token: string): void {
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* sin almacenamiento: la sesión dura lo que la pestaña */ }
  },
  clear(): void {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* nada */ }
  },
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = portalSession.get();
  const response = await fetch(`${apiClient.baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new PortalApiError(response.status, payload.error ?? "request_failed");
  }
  return (await response.json()) as T;
}

export interface PortalMe {
  name: string;
  cutoffTime: string;
  minDate: string;
  maxDate: string;
  afterCutoff: boolean;
  slots: Array<{ value: string; label: string }>;
}
export interface PortalProduct {
  productId: string;
  name: string;
  orderUnit: "kg" | "bolsa" | "unidad";
  unitLabel: string;
  price: string;
  taxRate: string;
}
export interface PortalOrderLine {
  productId: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineSubtotal: string;
}
export type PortalOrderState = "received" | "confirmed" | "prepared" | "delivered" | "rejected" | "cancelled";
export interface PortalOrder {
  id: string;
  state: PortalOrderState;
  deliveryDate: string;
  slots: string[];
  wantsInvoice: boolean;
  notes: string | null;
  rejectReason: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  createdAt: string;
  lines: PortalOrderLine[];
}
export interface PortalOrderInput {
  deliveryDate: string;
  slots: string[];
  wantsInvoice: boolean;
  notes: string | null;
  lines: Array<{ productId: string; quantity: string }>;
}

export const portalApi = {
  login: (username: string, password: string) => request<{ token: string; expiresAt: string; name: string }>("POST", "/portal/login", { username, password }),
  logout: () => request<{ ok: boolean }>("POST", "/portal/logout"),
  me: () => request<PortalMe>("GET", "/portal/me"),
  catalog: () => request<{ items: PortalProduct[] }>("GET", "/portal/catalog"),
  orders: () => request<{ items: PortalOrder[] }>("GET", "/portal/orders"),
  createOrder: (input: PortalOrderInput) => request<PortalOrder>("POST", "/portal/orders", input),
  cancelOrder: (id: string) => request<PortalOrder>("POST", `/portal/orders/${id}/cancel`),
};

/** Importe en euros con coma y dos decimales. */
export const euro = (value: number | string): string => `${Number(value).toFixed(2).replace(".", ",")} €`;

/** Cálculo orientativo (el servidor recalcula y manda el total definitivo). */
export function estimate(items: PortalProduct[], quantities: Record<string, number>) {
  let subtotal = 0;
  let tax = 0;
  const lines: Array<{ product: PortalProduct; quantity: number; subtotal: number }> = [];
  for (const product of items) {
    const quantity = quantities[product.productId] ?? 0;
    if (!(quantity > 0)) continue;
    const lineCents = Math.round(quantity * Number(product.price) * 100);
    subtotal += lineCents;
    tax += Math.round((lineCents * Number(product.taxRate)) / 100);
    lines.push({ product, quantity, subtotal: lineCents / 100 });
  }
  return { lines, subtotal: subtotal / 100, tax: tax / 100, total: (subtotal + tax) / 100 };
}

export const STATE_LABEL: Record<PortalOrderState, string> = {
  received: "Recibido · pendiente de confirmar",
  confirmed: "Confirmado",
  prepared: "Preparado",
  delivered: "Entregado",
  rejected: "Rechazado",
  cancelled: "Cancelado",
};

export const formatDate = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
