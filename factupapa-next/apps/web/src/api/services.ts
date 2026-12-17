import { apiClient } from "./client";
import type { CustomerInsights, LiveStats } from "../stats/stats-helpers";
import { bagDetailEnabled } from "../utils/pdf-preferences";
import type {
  Contact,
  ContactInput,
  ContactType,
  CurrentUser,
  EffectiveProduct,
  ImportBatch,
  ImportEntityType,
  DeliveryNote,
  ImportPreview,
  ImportSourceFormat,
  ImportStrategy,
  ImportColumnDetection,
  ImportMapping,
  Invoice,
  InvoicePeriodKind,
  TaxProfile,
  TaxForecast,
  Page,
  Product,
  ProductInput,
  ProductUnit,
  SalesPreferences,
  PurchaseInvoice,
  PurchaseRegistrySyncResult,
  PurchaseRegistryStatus,
  PurchaseLineInput,
  RecurringExpense,
  StockItem,
  StockMovement,
  FinanceSummary,
  MonthlyFinanceSummary,
  Payment,
  CustomerAccount,
  ProductionRun,
  ActiveSession,
} from "./types";

function queryString(
  values: Record<string, string | number | boolean | undefined>,
): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const authApi = {
  me: () => apiClient.request<CurrentUser>("/me"),
  login: (email: string, password: string) => apiClient.login(email, password),
  logout: () => apiClient.logout(),
  refresh: () => apiClient.refresh(),
  sessions: () =>
    apiClient.request<{ items: ActiveSession[] }>("/auth/sessions"),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiClient.request<void>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  revokeOtherSessions: () =>
    apiClient.request<{ revoked: number }>("/auth/sessions/revoke-others", {
      method: "POST",
      body: "{}",
    }),
};

export interface GmailConnection {
  available: boolean;
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  canRead: boolean;
  canWriteDrive: boolean;
  canWriteSheets: boolean;
  lastInboxSyncAt: string | null;
  lastInboxSyncStatus: string | null;
}

export const gmailApi = {
  status: () => apiClient.request<GmailConnection>("/integrations/gmail"),
  connect: () =>
    apiClient.request<{ url: string }>("/integrations/gmail/connect", {
      method: "POST",
      body: "{}",
    }),
  disconnect: () =>
    apiClient.request<void>("/integrations/gmail", { method: "DELETE" }),
  sync: () =>
    apiClient.request<{ messages: number; messagesScanned: number; attachmentsSeen: number; ignored: number; candidates: number; autoImported: number; imported: number; duplicates: number; review: number; failed: number }>(
      "/integrations/gmail/sync",
      { method: "POST", body: "{}", timeoutMs: 180_000 },
    ),
  sendInvoice: (invoiceId: string) =>
    apiClient.request<{ sent: true; email: string; messageId: string; from?: string; fromFallback?: boolean; fromUnverified?: boolean }>(
      `/invoices/${invoiceId}/send-gmail`,
      { method: "POST", body: JSON.stringify({ bags: bagDetailEnabled() }), timeoutMs: 30_000 },
    ),
};

export const contactsApi = {
  list: (params: {
    search?: string;
    type?: ContactType;
    isActive?: boolean;
    page?: number;
    pageSize?: number;
  }) => apiClient.request<Page<Contact>>(`/contacts${queryString(params)}`),
  get: (id: string) => apiClient.request<Contact>(`/contacts/${id}`),
  create: (input: ContactInput) =>
    apiClient.request<Contact>("/contacts", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  update: (id: string, input: Partial<ContactInput> & { isActive?: boolean }) =>
    apiClient.request<Contact>(`/contacts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deactivate: (id: string) =>
    apiClient.request<void>(`/contacts/${id}`, { method: "DELETE" }),
};

export const productsApi = {
  list: (params: {
    search?: string;
    isActive?: boolean;
    page?: number;
    pageSize?: number;
  }) => apiClient.request<Page<Product>>(`/products${queryString(params)}`),
  get: (id: string) => apiClient.request<Product>(`/products/${id}`),
  create: (input: ProductInput) =>
    apiClient.request<Product>("/products", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  update: (id: string, input: Partial<ProductInput> & { isActive?: boolean }) =>
    apiClient.request<Product>(`/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deactivate: (id: string) =>
    apiClient.request<void>(`/products/${id}`, { method: "DELETE" }),
};

export const pricingApi = {
  list: (
    contactId: string,
    params: { search?: string; page?: number; pageSize?: number },
  ) =>
    apiClient.request<Page<EffectiveProduct>>(
      `/contacts/${contactId}/products${queryString(params)}`,
    ),
  upsert: (
    contactId: string,
    productId: string,
    input: { price: string; validFrom?: string; isActive?: boolean },
  ) =>
    apiClient.request(`/contacts/${contactId}/products/${productId}/price`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  deactivate: (contactId: string, productId: string) =>
    apiClient.request<void>(
      `/contacts/${contactId}/products/${productId}/price`,
      { method: "DELETE" },
    ),
};

export const importsApi = {
  validate: (input: {
    entityType: ImportEntityType;
    sourceFormat: ImportSourceFormat;
    content: string;
    mappingId?: string;
    mapping?: Record<string, string>;
  }) =>
    apiClient.request<ImportPreview>("/imports/validate", {
      method: "POST",
      body: JSON.stringify(input),
      timeoutMs: 30_000,
    }),
  list: (page = 1, pageSize = 25) =>
    apiClient.request<Page<ImportBatch>>(
      `/imports${queryString({ page, pageSize })}`,
    ),
  get: (id: string) => apiClient.request<ImportPreview>(`/imports/${id}`),
  confirm: (id: string, strategy: ImportStrategy) =>
    apiClient.request(`/imports/${id}/confirm`, {
      method: "POST",
      body: JSON.stringify({ strategy }),
      timeoutMs: 30_000,
    }),
  cancel: (id: string) =>
    apiClient.request<void>(`/imports/${id}/cancel`, {
      method: "POST",
      body: "{}",
    }),
  detectColumns: (input: {
    entityType: ImportEntityType;
    sourceFormat: ImportSourceFormat;
    content: string;
  }) =>
    apiClient.request<ImportColumnDetection>("/imports/detect-columns", {
      method: "POST",
      body: JSON.stringify(input),
      timeoutMs: 30_000,
    }),
  mappings: (entityType: ImportEntityType) =>
    apiClient.request<{ items: ImportMapping[] }>(
      `/import-mappings${queryString({ entityType })}`,
    ),
  saveMapping: (input: {
    name: string;
    entityType: ImportEntityType;
    sourceFormat: ImportSourceFormat;
    mapping: Record<string, string>;
  }) =>
    apiClient.request<ImportMapping>("/import-mappings", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteMapping: (id: string) =>
    apiClient.request<void>(`/import-mappings/${id}`, { method: "DELETE" }),
};

export const deliveryNotesApi = {
  list: (params: Record<string, string | number | boolean | undefined> = {}) =>
    apiClient.request<Page<DeliveryNote>>(
      `/delivery-notes${queryString(params)}`,
    ),
  get: (id: string) => apiClient.request<DeliveryNote>(`/delivery-notes/${id}`),
  create: (input: {
    contactId: string;
    series: string;
    issueDate: string;
    notes?: string | null;
  }) =>
    apiClient.request<DeliveryNote>("/delivery-notes", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  update: (
    id: string,
    input: { issueDate?: string; notes?: string | null },
  ) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  delete: (id: string) =>
    apiClient.request<void>(`/delivery-notes/${id}`, { method: "DELETE" }),
  addLine: (
    id: string,
    input: { productId: string; quantity: string; unitPrice?: string },
  ) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}/lines`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateLine: (
    id: string,
    lineId: string,
    input: { quantity: string; unitPrice?: string },
  ) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}/lines/${lineId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteLine: (id: string, lineId: string) =>
    apiClient.request<void>(`/delivery-notes/${id}/lines/${lineId}`, {
      method: "DELETE",
    }),
  issue: (id: string) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}/issue`, {
      method: "POST",
      body: "{}",
    }),
  setPaid: (id: string, input: { paid: boolean; side?: "side_a" | "side_b" }) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}/paid`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  cancel: (id: string) =>
    apiClient.request<DeliveryNote>(`/delivery-notes/${id}/cancel`, {
      method: "POST",
      body: "{}",
    }),
  numberPreview: (series: string) =>
    apiClient.request<{ series: string; number: number }>(
      `/delivery-notes/number-preview${queryString({ series })}`,
    ),
  fromLast: (input: {
    contactId: string;
    series: string;
    issueDate: string;
    notes?: string | null;
  }) =>
    apiClient.request<DeliveryNote>("/delivery-notes/from-last", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  downloadPdf: (id: string, options: { prices?: boolean; copies?: number; bags?: boolean } = {}) =>
    apiClient.download(
      `/delivery-notes/${id}/pdf${queryString({
        prices: options.prices === false ? "0" : "1",
        copies: options.copies ?? 1,
        bags: (options.bags ?? bagDetailEnabled()) ? "1" : undefined,
      })}`,
    ),
};

export const invoicesApi = {
  list: (params: Record<string, string | number | boolean | undefined> = {}) =>
    apiClient.request<Page<Invoice>>(`/invoices${queryString(params)}`),
  get: (id: string) => apiClient.request<Invoice>(`/invoices/${id}`),
  create: (input: {
    contactId: string;
    series: string;
    issueDate: string;
    notes?: string | null;
    dueDate?: string | null;
    periodKind?: InvoicePeriodKind | null;
    operationStartDate?: string | null;
    operationEndDate?: string | null;
    deliveryDates?: string[];
    paymentTerms?: string | null;
    generalInformation?: string | null;
    applyContactDefaults?: boolean;
  }) =>
    apiClient.request<Invoice>("/invoices", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  fromDeliveryNotes: (input: {
    deliveryNoteIds: string[];
    series: string;
    issueDate: string;
    periodKind?: InvoicePeriodKind;
  }) =>
    apiClient.request<Invoice>("/invoices/from-delivery-notes", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  addLine: (
    id: string,
    input: { productId: string; quantity: string; unitPrice?: string; packageQuantity?: string; deliveryDate?: string | null },
  ) =>
    apiClient.request<Invoice>(`/invoices/${id}/lines`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateLine: (
    id: string,
    lineId: string,
    input: { productId?: string | null; description?: string; quantity: string; unit?: ProductUnit; unitPrice?: string; taxRate?: string; position?: number; deliveryDate?: string | null },
  ) =>
    apiClient.request<Invoice>(`/invoices/${id}/lines/${lineId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  deleteLine: (id: string, lineId: string) =>
    apiClient.request<void>(`/invoices/${id}/lines/${lineId}`, {
      method: "DELETE",
    }),
  issue: (id: string) =>
    apiClient.request<Invoice>(`/invoices/${id}/issue`, {
      method: "POST",
      body: "{}",
    }),
  cancel: (id: string) =>
    apiClient.request<Invoice>(`/invoices/${id}/cancel`, {
      method: "POST",
      body: "{}",
    }),
  /** Borra una factura emitida por error (solo la última de su serie) y libera su número. */
  deleteMistaken: (id: string) =>
    apiClient.request<{ deleted: true; series: string; number: number | null; driveFileId: string | null }>(`/invoices/${id}/delete-mistaken`, {
      method: "POST",
      body: "{}",
    }),
  downloadPdf: (id: string, options: { bags?: boolean } = {}) =>
    apiClient.download(`/invoices/${id}/pdf${queryString({ bags: (options.bags ?? bagDetailEnabled()) ? "1" : undefined })}`),
  update: (
    id: string,
    input: Partial<
      Pick<
        Invoice,
        | "contactId"
        | "series"
        | "issueDate"
        | "dueDate"
        | "notes"
        | "periodKind"
        | "operationStartDate"
        | "operationEndDate"
        | "deliveryDates"
        | "paymentTerms"
        | "generalInformation"
      >
    >,
  ) =>
    apiClient.request<Invoice>(`/invoices/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
};

export const salesPreferencesApi = {
  get: () => apiClient.request<SalesPreferences>("/sales-preferences"),
  update: (input: SalesPreferences) =>
    apiClient.request<SalesPreferences>("/sales-preferences", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  activateNumbering: (input: {
    prefix: string;
    nextNumber: number;
    year: number;
    confirmation: string;
  }) =>
    apiClient.request<SalesPreferences>(
      "/sales-preferences/activate-numbering",
      { method: "POST", body: JSON.stringify(input) },
    ),
};

export const financeApi = {
  summary: (from?: string, to?: string) =>
    apiClient.request<FinanceSummary>(
      `/finance/summary${queryString({ from, to })}`,
    ),
  monthlySummary: (months = 6) =>
    apiClient.request<MonthlyFinanceSummary[]>(
      `/finance/monthly${queryString({ months })}`,
    ),
  purchases: (from?: string, to?: string) =>
    apiClient.request<PurchaseInvoice[]>(
      `/purchases${queryString({ from, to })}`,
    ),
  syncPurchaseRegistry: () =>
    apiClient.request<PurchaseRegistrySyncResult>("/purchases/registry-sync", {
      method: "POST",
      body: "{}",
      timeoutMs: 25_000,
    }),
  purchaseRegistryStatus: () =>
    apiClient.request<PurchaseRegistryStatus>(
      "/purchases/registry-status",
    ),
  confirmedPurchasesForExport: (from?: string, to?: string) =>
    apiClient.request<PurchaseInvoice[]>(
      `/purchases/export${queryString({ from, to })}`,
    ),
  purchase: (id: string) =>
    apiClient.request<PurchaseInvoice>(`/purchases/${id}`),
  pendingPurchaseDocuments: () =>
    apiClient.request<Array<{
      id: string;
      filename: string;
      mimeType: string;
      byteSize: string;
      status: string;
      extractedData: Record<string, unknown>;
      createdAt: string;
      senderEmail: string | null;
      subject: string | null;
      receivedAt: string | null;
    }>>("/purchase-documents"),
  rejectedPurchaseDocuments: () =>
    apiClient.request<Array<{
      id: string;
      filename: string;
      mimeType: string;
      byteSize: string;
      status: string;
      extractedData: Record<string, unknown>;
      createdAt: string;
      updatedAt: string;
      senderEmail: string | null;
      subject: string | null;
      receivedAt: string | null;
    }>>("/purchase-documents/rejected"),
  pendingPurchaseDocument: (id: string) =>
    apiClient.request<{
      id: string;
      filename: string;
      mimeType: string;
      byteSize: string;
      status: string;
      extractedData: Record<string, unknown>;
      createdAt: string;
      senderEmail: string | null;
      subject: string | null;
      receivedAt: string | null;
    }>(`/purchase-documents/${id}/metadata`),
  rejectPendingPurchaseDocument: (id: string) =>
    apiClient.request<void>(`/purchase-documents/${id}`, { method: "DELETE" }),
  restoreRejectedPurchaseDocument: (id: string) =>
    apiClient.request<void>(`/purchase-documents/${id}/restore`, {
      method: "POST",
      body: "{}",
    }),
  archivePurchaseDocument: (input: {
    filename: string;
    mimeType: string;
    contentBase64: string;
  }) =>
    apiClient.request<{
      id: string;
      filename: string;
      mimeType: string;
      byteSize: string;
      status: string;
    }>("/purchase-documents", {
      method: "POST",
      body: JSON.stringify(input),
      timeoutMs: 30_000,
    }),
  downloadPurchaseDocument: (id: string) =>
    apiClient.download(`/purchase-documents/${id}`),
  createPurchase: (input: {
    supplierId: string;
    documentId: string | null;
    supplierInvoiceNumber: string | null;
    issueDate: string;
    dueDate: string | null;
    category: string;
    notes: string | null;
    lines: PurchaseLineInput[];
  }) =>
    apiClient.request<PurchaseInvoice>("/purchases", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  transitionPurchase: (id: string, action: "confirm" | "cancel") =>
    apiClient.request<PurchaseInvoice>(`/purchases/${id}/${action}`, {
      method: "POST",
      body: "{}",
    }),
  deletePurchase: (id: string) =>
    apiClient.request<void>(`/purchases/${id}`, { method: "DELETE" }),
  recurring: () => apiClient.request<RecurringExpense[]>("/recurring-expenses"),
  createRecurring: (
    input: Omit<RecurringExpense, "id" | "isActive" | "supplierName">,
  ) =>
    apiClient.request<RecurringExpense>("/recurring-expenses", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deactivateRecurring: (id: string) =>
    apiClient.request<void>(`/recurring-expenses/${id}`, { method: "DELETE" }),
  stock: () => apiClient.request<StockItem[]>("/stock"),
  stockMovements: (productId?: string) =>
    apiClient.request<StockMovement[]>(
      `/stock/movements${queryString({ productId })}`,
    ),
  adjustStock: (input: {
    productId: string;
    occurredOn: string;
    quantityDelta: string;
    reason: "initial" | "loss" | "correction" | "other";
    note: string | null;
  }) =>
    apiClient.request("/stock/adjustments", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  setStockLevel: (input: {
    productId: string;
    occurredOn: string;
    targetQuantity: string;
    note: string | null;
  }) =>
    apiClient.request("/stock/level", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  setFridgeStock: (input: { productId: string; quantity: string; note?: string | null; location?: FridgeLocation }) =>
    apiClient.request("/stock/fridge", { method: "POST", body: JSON.stringify(input) }),
  productionRuns: () => apiClient.request<ProductionRun[]>("/production-runs"),
  createProductionRun: (input: {
    inputProductId:string; outputProductId:string; occurredOn:string;
    inputQuantity:string; outputQuantity:string; packageQuantity:string|null; notes:string|null; contactId?:string|null;
  }) => apiClient.request<{id:string}>("/production-runs", {
    method:"POST", body:JSON.stringify(input),
  }),
};

export const accountsApi = {
  customer: (contactId: string) =>
    apiClient.request<CustomerAccount>(`/contacts/${contactId}/account`),
  invoicePayments: (invoiceId: string) =>
    apiClient.request<Payment[]>(`/invoices/${invoiceId}/payments`),
  purchasePayments: (purchaseId: string) =>
    apiClient.request<Payment[]>(`/purchases/${purchaseId}/payments`),
  addInvoicePayment: (invoiceId: string, input: {
    amount: string; paidAt: string; method: string | null; reference: string | null; notes: string | null;
    ledgerSide?: "side_a" | "side_b" | null;
  }) => apiClient.request<Payment>(`/invoices/${invoiceId}/payments`, {
    method: "POST", body: JSON.stringify(input),
  }),
  addPurchasePayment: (purchaseId: string, input: {
    amount: string; paidAt: string; method: string | null; reference: string | null; notes: string | null;
  }) => apiClient.request<Payment>(`/purchases/${purchaseId}/payments`, {
    method: "POST", body: JSON.stringify(input),
  }),
  deletePayment: (id: string) =>
    apiClient.request<void>(`/payments/${id}`, { method: "DELETE" }),
};

export interface TeamMember {
  id: string;
  email: string;
  role: "partner";
  createdAt: string;
  lastLoginAt: string | null;
  /** true cuando el socio ya ha entrado alguna vez con su cuenta de Google. */
  registered: boolean;
  welcomeMessage: string | null;
}

export const teamApi = {
  list: () =>
    apiClient.request<{ items: TeamMember[]; limit: number }>("/team/members"),
  add: (email: string, welcomeMessage?: string) =>
    apiClient.request<TeamMember>("/team/members", {
      method: "POST",
      body: JSON.stringify({ email, welcomeMessage: welcomeMessage || undefined }),
    }),
  setWelcome: (id: string, welcomeMessage: string) =>
    apiClient.request<void>(`/team/members/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ welcomeMessage }),
    }),
  myWelcome: () => apiClient.request<{ message: string | null }>("/team/welcome"),
  remove: (id: string) =>
    apiClient.request<void>(`/team/members/${id}`, { method: "DELETE" }),
};

export const taxApi = {
  profile: () => apiClient.request<TaxProfile>("/tax/profile"),
  updateProfile: (input: TaxProfile) =>
    apiClient.request<TaxProfile>("/tax/profile", { method: "PUT", body: JSON.stringify(input) }),
  forecast: (year: number, quarter: number) =>
    apiClient.request<TaxForecast>(`/tax/forecast?year=${year}&quarter=${quarter}`),
};

export type FridgeLocation = "local" | "garage";
export const FRIDGE_LOCATIONS: ReadonlyArray<{ value: FridgeLocation; label: string }> = [
  { value: "local", label: "Nevera del local" },
  { value: "garage", label: "Nevera del garaje" },
];

/** Estadísticas en directo: esta semana frente a la anterior, día a día. */
export const statsApi = {
  live: () => apiClient.request<LiveStats>("/stats/live"),
  explore: () => apiClient.request<import("../stats/explore").ExploreData>("/stats/explore"),
  weeklyVolume: () => apiClient.request<import("../stats/weekly").WeeklyData>("/stats/weekly-volume"),
  customer: (contactId: string) => apiClient.request<CustomerInsights>(`/finance/customers/${contactId}/insights`),
};

export interface PotatoOverview {
  potatoKg: string;
  /** Total: local + garaje. */
  fridgeKg: string;
  fridgeLocalKg: string;
  fridgeGarageKg: string;
  items: Array<{
    productId: string;
    name: string;
    unit: string;
    fridgeQuantity: string | null;
    fridgeLocalQuantity?: string | null;
    fridgeGarageQuantity?: string | null;
    packageLabel: string | null;
    unitsPerPackage: string | null;
  }>;
}

/** Stock de patata y nevera para el inicio de los socios (sin costes). */
export const potatoApi = {
  overview: () => apiClient.request<PotatoOverview>("/stock/potato"),
  setLevel: (kg: string) =>
    apiClient.request("/stock/potato/level", { method: "POST", body: JSON.stringify({ kg }) }),
  fridge: (input: { productId: string; quantity: string; mode: "set" | "add"; location?: FridgeLocation }) =>
    apiClient.request("/stock/potato/fridge", { method: "POST", body: JSON.stringify(input) }),
};

export interface ContactPerson {
  id: string;
  contactId: string;
  name: string;
  role: string | null;
  phone: string | null;
}

/** Personas de contacto de un cliente o proveedor (nombre, cargo, teléfono). */
export const contactPeopleApi = {
  list: (contactId: string) =>
    apiClient.request<{ items: ContactPerson[] }>(`/contacts/${contactId}/people`),
  create: (contactId: string, input: { name: string; role: string | null; phone: string | null }) =>
    apiClient.request<ContactPerson>(`/contacts/${contactId}/people`, { method: "POST", body: JSON.stringify(input) }),
  update: (contactId: string, personId: string, input: { name: string; role: string | null; phone: string | null }) =>
    apiClient.request<ContactPerson>(`/contacts/${contactId}/people/${personId}`, { method: "PATCH", body: JSON.stringify(input) }),
  remove: (contactId: string, personId: string) =>
    apiClient.request<void>(`/contacts/${contactId}/people/${personId}`, { method: "DELETE" }),
};

