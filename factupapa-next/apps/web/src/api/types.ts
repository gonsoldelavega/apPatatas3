export type ContactType = "customer" | "supplier" | "both";
export type InvoicePeriodMode = "manual" | "weekly" | "fortnightly" | "monthly";
/** Tipo de factura según su periodo. */
export type InvoicePeriodKind = "single" | "weekly" | "fortnightly" | "monthly";
export type ProductUnit = "kg" | "g" | "unit" | "box" | "custom";
export type PackageKind = "none" | "bag" | "box" | "sack" | "tray" | "custom";
export type ImportEntityType =
  | "contacts"
  | "products"
  | "contact_product_prices";
export type ImportSourceFormat = "csv" | "json";
export type ImportStatus =
  | "pending"
  | "validated"
  | "importing"
  | "completed"
  | "failed"
  | "cancelled";
export type ImportStrategy =
  | "skip_existing"
  | "update_existing"
  | "fail_on_conflict";

export interface Address {
  street?: string;
  line2?: string;
  postalCode?: string;
  city?: string;
  province?: string;
  country?: string;
}

export interface Contact {
  id: string;
  type: ContactType;
  legalName: string;
  tradeName: string | null;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  address: Address;
  notes: string | null;
  usualOrder?: string | null;
  paymentTermsDays: number;
  paymentTermsText: string | null;
  defaultInvoiceInformation: string | null;
  applyInvoiceDefaults: boolean;
  invoicePeriodMode: InvoicePeriodMode;
  autoEmailOnPaid?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ContactInput = Omit<
  Contact,
  | "id"
  | "isActive"
  | "createdAt"
  | "updatedAt"
  | "paymentTermsDays"
  | "paymentTermsText"
  | "defaultInvoiceInformation"
  | "applyInvoiceDefaults"
  | "invoicePeriodMode"
  | "autoEmailOnPaid"
> &
  Partial<
    Pick<
      Contact,
      | "paymentTermsDays"
      | "paymentTermsText"
      | "defaultInvoiceInformation"
      | "applyInvoiceDefaults"
      | "invoicePeriodMode"
      | "autoEmailOnPaid"
    >
  >;

export interface Margin {
  amount: string;
  percentage: string;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  /** Nombre corto para facturas y albaranes (PDF). Vacío: abreviatura automática. */
  documentName?: string | null;
  unit: ProductUnit;
  salePrice: string;
  estimatedCost: string | null;
  packageKind: PackageKind;
  packageLabel: string | null;
  unitsPerPackage: string | null;
  packageCost: string | null;
  expectedLossRate: string;
  realUnitCost: string | null;
  taxRate: string;
  margin: Margin | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProductInput = Omit<
  Product,
  "id" | "margin" | "realUnitCost" | "isActive" | "createdAt" | "updatedAt" |
  "packageKind" | "packageLabel" | "unitsPerPackage" | "packageCost" | "expectedLossRate"
> & Partial<Pick<Product,"packageKind" | "packageLabel" | "unitsPerPackage" | "packageCost" | "expectedLossRate">>;

export interface EffectiveProduct {
  id: string;
  name: string;
  sku: string | null;
  unit: ProductUnit;
  salePrice: string;
  specificPrice: string | null;
  effectivePrice: string;
  taxRate: string;
  margin: Margin | null;
}

export type TaxRegime = "direct" | "objective" | "not_applicable";
export interface TaxProfile { incomeTaxRegime: TaxRegime; irpfRate: string; annualMinoration: string; }
export interface TaxForecast {
  year: number; quarter: number; from: string; to: string; label: string; estimateLabel: string; incomplete: boolean;
  vat: { salesBase: number; salesTax: number; purchaseBase: number; deductibleTax: number; balance: number };
  irpf: { applicable: boolean; regime: TaxRegime; accumulatedIncome: number; accumulatedExpenses: number; net: number; rate: number; previousPayments: number; withholdings: number; result: number };
  reserve: number; quality: { salesCount: number; purchaseCount: number; warnings: string[] };
}

export interface CurrentUser {
  id: string;
  email: string;
  displayName: string;
  company: { id: string; name: string };
  membership: { role: string };
}

export interface ActiveSession {
  familyId: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AuthTokens {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

export interface SalesPreferences {
  invoicePrefix: string;
  invoiceStartNumber: number;
  defaultTaxRate: string;
  primarySalesFlow: "adaptive" | "invoices" | "delivery_notes";
  numberingMode: "test" | "live";
  numberingActivatedAt: string | null;
}

export interface PurchaseLineInput {
  productId: string | null;
  description: string;
  quantity: string;
  unit: ProductUnit;
  unitCost: string;
  taxRate: string;
}
export interface PurchaseInvoice {
  id: string;
  supplierId: string | null;
  documentId: string | null;
  supplierName: string | null;
  supplierTaxId: string | null;
  supplierInvoiceNumber: string | null;
  issueDate: string;
  dueDate: string | null;
  status: "draft" | "confirmed" | "cancelled";
  category: string;
  subtotal: string;
  taxTotal: string;
  total: string;
  notes: string | null;
  paidTotal: string;
  balanceDue: string;
  paymentStatus: "unpaid" | "partial" | "paid" | "overdue";
  sourceRegistryUrl?: string | null;
  sourceRegistryFilename?: string | null;
  lines?: Array<
    PurchaseLineInput & {
      id: string;
      lineSubtotal: string;
      lineTax: string;
      lineTotal: string;
      position: number;
    }
  >;
}
export interface PurchaseRegistrySyncResult {
  fetched: number;
  imported: number;
  skipped: number;
  drafts: number;
  paid: number;
  /** Filas del Registro a las que les falta fecha, base, IVA o total. */
  incomplete?: Array<{ invoice: string | null; supplier: string }>;
}
export interface PurchaseRegistryStatus {
  configured: boolean;
  label: string;
  /** Resultado de la última importación automática (cada 30 min); null si aún no se ha hecho ninguna. */
  lastAutoSync?: { at: string; ok: boolean; imported: number; drafts: number; incomplete: number; error?: string } | null;
}
export interface OcrBudgetStatus {
  dailyAttempts: number;
  dailyLimit: number;
  monthlyAttempts: number;
  monthlyLimit: number;
  accountedMicrousd: number;
  budgetMicrousd: number;
  remainingMicrousd: number;
}
export interface RecurringExpense {
  id: string;
  supplierId: string | null;
  supplierName?: string | null;
  name: string;
  category: string;
  amount: string;
  taxRate: string;
  chargeDay: number;
  startsOn: string;
  endsOn: string | null;
  isActive: boolean;
  notes: string | null;
}
export interface StockItem {
  productId: string;
  name: string;
  unit: ProductUnit;
  /** true cuando comparte existencias con el resto de productos de patata/agria. */
  sharedStock?: boolean;
  /** Bolsas o kg ya preparados en la nevera (recuento menos ventas posteriores); null si no se ha contado. */
  fridgeQuantity?: string | null;
  /** Lo que hay en la nevera del local (descontadas las ventas posteriores) y en la del garaje. */
  fridgeLocalQuantity?: string | null;
  fridgeGarageQuantity?: string | null;
  fridgeCountedAt?: string | null;
  packageLabel?: string | null;
  unitsPerPackage?: string | null;
  quantity: string;
  salePrice: string;
  estimatedCost: string | null;
  averagePurchaseCost: string | null;
  potentialRevenue: string;
  stockValue: string | null;
  potentialGrossMargin: string | null;
}
export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  unit: ProductUnit;
  occurredOn: string;
  kind: "purchase" | "sale" | "adjustment" | "production";
  quantityDelta: string;
  reference: string;
}
export interface FinanceSummary {
  sales: string;
  purchases: string;
  recurring: string;
  balance: string;
  /** Albaranes emitidos y aún sin facturar del periodo (sin IVA). */
  deliveryNotes: string;
  /** Facturas + albaranes sin facturar − compras − gastos recurrentes. */
  balanceWithDeliveryNotes: string;
  stockKg: string;
  potentialRevenue: string;
  criticalStockProducts: number;
  receivables: string;
  overdueReceivables: string;
  payables: string;
  /** Borradores del periodo: NO entran en el resultado hasta confirmarse o emitirse. */
  notCounted?: Record<"purchaseDrafts" | "invoiceDrafts" | "noteDrafts", { count: number; total: string }>;
}
export interface MonthlyFinanceSummary {
  month: string;
  sales: string;
  purchases: string;
  recurring: string;
  balance: string;
  /** Mismas reglas que el resumen de Inicio: albaranes sin IVA y gastos fijos del mes. */
  deliveryNotes?: string;
  balanceWithDeliveryNotes?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ImportRow {
  rowNumber: number;
  classification:
    | "new"
    | "possible_update"
    | "duplicate"
    | "conflict"
    | "error";
  proposedAction: "create" | "update" | "skip" | "reject";
  normalizedData: Record<string, unknown>;
  errors: string[];
  warnings: string[];
}

export interface ImportBatch {
  id: string;
  entityType: ImportEntityType;
  sourceFormat: ImportSourceFormat;
  status: ImportStatus;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  validationSummary: Record<string, unknown>;
  mappingUsed?: Record<string, string>;
  createdAt: string;
  validatedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
}

export interface ImportPreview extends ImportBatch {
  rows: ImportRow[];
  reused: boolean;
}

export interface ImportColumnDetection {
  columns: string[];
  proposedMapping: Record<string, string>;
  requiredFields: string[];
  fields: { key: string; label: string; required: boolean }[];
  duplicateColumns: string[];
  unknownColumns: string[];
  ambiguities: string[];
  valid: boolean;
}

export interface ImportMapping {
  id: string;
  name: string;
  entityType: ImportEntityType;
  sourceFormat: ImportSourceFormat;
  mapping: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface SalesLine {
  id: string;
  productId: string | null;
  description: string;
  quantity: string;
  unit: ProductUnit;
  unitPrice: string;
  taxRate: string;
  lineSubtotal: string;
  lineTax: string;
  lineTotal: string;
  position: number;
  deliveryDate?: string | null;
  packageKind?: Exclude<PackageKind, "none"> | null;
  packageLabel?: string | null;
  packageQuantity?: string | null;
  unitsPerPackage?: string | null;
}
export interface DeliveryNote {
  id: string;
  createdByName?: string | null;
  paidAt?: string | null;
  paidByName?: string | null;
  /** Factura en la que se incluyó (solo en el detalle de un albarán facturado). */
  invoice?: { id: string; series: string; number: number | null; status: "draft" | "issued" | "cancelled" } | null;
  contactId: string;
  number: number | null;
  series: string;
  issueDate: string;
  status: "draft" | "issued" | "invoiced" | "cancelled";
  notes: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  lines?: SalesLine[];
}
export interface Invoice {
  id: string;
  createdByName?: string | null;
  contactId: string;
  number: number | null;
  series: string;
  issueDate: string;
  dueDate: string | null;
  /** Nombre del emisor tal como salió en la factura. */
  issuerLegalName?: string;
  /** null en facturas antiguas (se muestran como hasta ahora). */
  periodKind?: InvoicePeriodKind | null;
  operationStartDate: string | null;
  operationEndDate: string | null;
  deliveryDates: string[];
  paymentTerms: string | null;
  generalInformation: string | null;
  status: "draft" | "issued" | "cancelled";
  paymentStatus?: "unpaid" | "partial" | "paid" | "overdue";
  paidTotal?: string;
  balanceDue?: string;
  notes: string | null;
  subtotal: string;
  taxTotal: string;
  total: string;
  sourceType: "manual" | "delivery_notes";
  contactLegalName: string;
  contactTaxId: string | null;
  contactEmail?: string | null;
  contactAddress: Address;
  lines?: SalesLine[];
  deliveryNoteIds?: string[];
}

export interface Payment {
  id: string;
  invoiceId: string | null;
  purchaseInvoiceId: string | null;
  contactId: string | null;
  direction: "incoming" | "outgoing";
  amount: string;
  paidAt: string;
  method: string | null;
  reference: string | null;
  notes: string | null;
  /** Solo al cobrar del todo una factura de un cliente con envío automático. */
  autoEmail?: { status: "sent" | "failed" | "skipped"; email?: string; reason?: string };
}

export interface CustomerAccount {
  contactId: string;
  invoicedTotal: string;
  paidTotal: string;
  outstandingTotal: string;
  overdueTotal: string;
  invoiceCount: number;
  lastInvoiceDate: string | null;
  invoices: Invoice[];
  payments: Payment[];
  topProducts: Array<{ productId: string | null; name: string; quantity: string; total: string }>;
}

export interface ProductionRun {
  id: string;
  inputProductId: string;
  inputProductName: string;
  outputProductId: string;
  outputProductName: string;
  occurredOn: string;
  inputQuantity: string;
  outputQuantity: string;
  lossQuantity: string;
  packageQuantity: string | null;
  notes: string | null;
  contactId?: string | null;
  contactName?: string | null;
}
