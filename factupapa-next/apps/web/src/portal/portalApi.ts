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
  username: string;
  /** Pedido mínimo (base sin IVA); "0.00" = sin mínimo. */
  minOrder: string;
  /** false hasta que el cliente cambia (o se le restablece) usuario/contraseña. */
  credentialsChanged: boolean;
  /** Primer día posible según antelación: "1" = desde mañana, "2" = 48 h. */
  minDateByLead: Record<string, string>;
}
export interface PortalProduct {
  productId: string;
  name: string;
  orderUnit: "kg" | "bolsa" | "unidad";
  unitLabel: string;
  /** Precio por unidad de pedido sin IVA; null = "solicitar precio". */
  price: string | null;
  pricePerKg: string | null;
  kgPerUnit: number | null;
  priceOnRequest: boolean;
  /** Agotado: se ve pero no se puede pedir. */
  unavailable: boolean;
  /** Marca de versión de la foto; null = sin foto. */
  imageVersion: number | null;
  leadDays: number;
  taxRate: string;
}
export interface PortalOrderLine {
  productId: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineSubtotal: string;
  priceOnRequest: boolean;
  pricePerKg: string | null;
  kgPerUnit: string | null;
}
export type PortalOrderState = "received" | "confirmed" | "prepared" | "delivered" | "rejected" | "cancelled";
export interface PortalOrder {
  id: string;
  state: PortalOrderState;
  deliveryDate: string;
  deliveryFrom: string | null;
  deliveryTo: string | null;
  timeText: string;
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
  deliveryFrom: string;
  deliveryTo: string;
  wantsInvoice: boolean;
  notes: string | null;
  lines: Array<{ productId: string; quantity: string }>;
}

export interface PortalStanding {
  id: string;
  weekday: number;
  deliveryFrom: string;
  deliveryTo: string;
  wantsInvoice: boolean;
  notes: string | null;
  isActive: boolean;
  nextDate: string;
  lines: Array<{ productId: string; name: string; quantity: string }>;
}
export const WEEKDAYS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
/** «los lunes», «los sábados»… */
export const everyWeekday = (weekday: number): string => `los ${WEEKDAYS[weekday]!.endsWith("s") ? WEEKDAYS[weekday] : `${WEEKDAYS[weekday]}s`}`;
/** Día de la semana ISO (1 = lunes … 7 = domingo) de una fecha YYYY-MM-DD. */
export const isoWeekday = (date: string): number => new Date(`${date}T12:00:00`).getDay() || 7;

export interface PortalDocuments {
  balance: { pending: string; pendingCount: number; overdue: string; overdueCount: number; uninvoicedNotes: string };
  months: string[];
  deliveryNotes: Array<{ id: string; label: string; date: string; total: string; state: "uninvoiced" | "invoiced" | "paid" }>;
  invoices: Array<{ id: string; label: string; date: string; dueDate: string | null; total: string; pending: string; paid: boolean; overdue: boolean }>;
}

export interface PortalPaymentInfo { holder: string; iban: string; ibanFormatted: string; bank: string | null; bizumPhone: string | null; instructions: string | null }

export type IncidentKind = "missing" | "quality" | "other";
export const INCIDENT_KIND_TEXT: Record<IncidentKind, string> = { missing: "Falta mercancía", quality: "Problema de calidad", other: "Otro problema" };
export interface PortalIncident {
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

async function fetchBlob(path: string): Promise<Blob> {
  const token = portalSession.get();
  const response = await fetch(`${apiClient.baseUrl}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new PortalApiError(response.status, "request_failed");
  return response.blob();
}

export const portalApi = {
  standing: () => request<{ items: PortalStanding[] }>("GET", "/portal/standing"),
  createStanding: (input: Omit<PortalOrderInput, "deliveryDate"> & { weekday: number }) => request<{ items: PortalStanding[] }>("POST", "/portal/standing", input),
  setStandingActive: (id: string, isActive: boolean) => request<{ items: PortalStanding[] }>("PATCH", `/portal/standing/${id}`, { isActive }),
  removeStanding: (id: string) => request<{ items: PortalStanding[] }>("DELETE", `/portal/standing/${id}`),
  documents: () => request<PortalDocuments>("GET", "/portal/documents"),
  paymentInfo: () => request<{ info: PortalPaymentInfo | null }>("GET", "/portal/payment-info"),
  incidents: () => request<{ items: PortalIncident[] }>("GET", "/portal/incidents"),
  createIncident: (input: { deliveryNoteId: string; kind: IncidentKind; note: string; photo?: { contentType: string; data: string } }) =>
    request<PortalIncident>("POST", "/portal/incidents", input),
  incidentPhoto: (id: string) => fetchBlob(`/portal/incidents/${id}/photo`),
  async openStatement(month: string): Promise<void> {
    const win = window.open("", "_blank");
    try {
      const blob = await fetchBlob(`/portal/documents/statement/${month}/pdf`);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url; else window.location.href = url;
    } catch (error) {
      win?.close();
      throw error;
    }
  },
  productImage: (productId: string) => fetchBlob(`/portal/products/${productId}/image`),
  /** Abre un PDF propio en otra pestaña (la ventana se abre antes para que el móvil no la bloquee). */
  async openPdf(kind: "delivery-notes" | "invoices", id: string): Promise<void> {
    const win = window.open("", "_blank");
    try {
      const blob = await fetchBlob(`/portal/documents/${kind}/${id}/pdf`);
      const url = URL.createObjectURL(blob);
      if (win) win.location.href = url; else window.location.href = url;
    } catch (error) {
      win?.close();
      throw error;
    }
  },
  login: (username: string, password: string) => request<{ token: string; expiresAt: string; name: string }>("POST", "/portal/login", { username, password }),
  logout: () => request<{ ok: boolean }>("POST", "/portal/logout"),
  me: () => request<PortalMe>("GET", "/portal/me"),
  catalog: () => request<{ items: PortalProduct[] }>("GET", "/portal/catalog"),
  orders: () => request<{ items: PortalOrder[] }>("GET", "/portal/orders"),
  createOrder: (input: PortalOrderInput) => request<PortalOrder>("POST", "/portal/orders", input),
  changeCredentials: (input: { currentPassword: string; newUsername?: string; newPassword?: string }) =>
    request<{ username: string }>("POST", "/portal/account/credentials", input),
  cancelOrder: (id: string) => request<PortalOrder>("POST", `/portal/orders/${id}/cancel`),
};

/** Importe en euros con coma y dos decimales. */
export const euro = (value: number | string): string => `${Number(value).toFixed(2).replace(".", ",")} €`;

/** Cálculo orientativo (el servidor recalcula y manda el total definitivo). */
export function estimate(items: PortalProduct[], quantities: Record<string, number>) {
  let subtotal = 0;
  let tax = 0;
  const lines: Array<{ product: PortalProduct; quantity: number; subtotal: number; onRequest: boolean }> = [];
  for (const product of items) {
    const quantity = quantities[product.productId] ?? 0;
    if (!(quantity > 0) || product.unavailable) continue;
    // Verdura "solicitar precio": va en el pedido pero no suma al total.
    const lineCents = product.price === null ? 0 : Math.round(quantity * Number(product.price) * 100);
    subtotal += lineCents;
    tax += Math.round((lineCents * Number(product.taxRate)) / 100);
    lines.push({ product, quantity, subtotal: lineCents / 100, onRequest: product.price === null });
  }
  const lead = Math.max(1, ...lines.map((line) => line.product.leadDays));
  return { lines, subtotal: subtotal / 100, tax: tax / 100, total: (subtotal + tax) / 100, lead, hasOnRequest: lines.some((line) => line.onRequest) };
}

export const STATE_LABEL: Record<PortalOrderState, string> = {
  received: "Recibido · pendiente de confirmar",
  confirmed: "Confirmado",
  prepared: "Preparado",
  delivered: "Entregado",
  rejected: "Rechazado",
  cancelled: "Cancelado",
};

/** "4 bolsas (10 kg)" / "12,5 kg" / "3 uds" para mostrar una cantidad pedida. */
export function quantityText(quantity: number, unit: string, kgPerUnit: number | null): string {
  const n = String(Math.round(quantity * 1000) / 1000).replace(".", ",");
  if (unit === "bolsa") {
    const kg = kgPerUnit ? ` (${String(Math.round(quantity * kgPerUnit * 1000) / 1000).replace(".", ",")} kg)` : "";
    return `${n} ${quantity === 1 ? "bolsa" : "bolsas"}${kg}`;
  }
  return unit === "kg" ? `${n} kg` : `${n} ${quantity === 1 ? "ud" : "uds"}`;
}

export const formatDate = (iso: string): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
