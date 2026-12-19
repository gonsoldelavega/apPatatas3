import { AnimatedMoney } from "../ui/AnimatedNumber";
import { PartnerWelcome, WorkspaceBlocks } from "../workspace/DashboardWorkspace";
import { CustomerBoard } from "../workspace/CustomerBoard";
import { PortalOrdersInbox } from "../workspace/PortalOrdersInbox";
import { StockQuick } from "../workspace/StockQuick";
import { PARTNER_HISTORY_FROM, useIsPartner } from "../auth/roles";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  Package,
  Plus,
  ReceiptText,
  ScrollText,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  contactsApi,
  deliveryNotesApi,
  financeApi,
  importsApi,
  invoicesApi,
} from "../api/services";
import type { FinanceSummary, Invoice, MonthlyFinanceSummary } from "../api/types";
import { formatDate, formatMoney } from "../utils/format";
import { currentPeriod, periodRange } from "../utils/period";

const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("es-ES", { month: "short", year: "2-digit" }).format(
    new Date(`${month}-01T12:00:00`),
  );

const monthPickerLabel = (month: string) => {
  const parts = new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
  }).formatToParts(new Date(`${month}-01T12:00:00`));
  const label = `${parts.find((part) => part.type === "month")?.value ?? ""} ${
    parts.find((part) => part.type === "year")?.value ?? ""
  }`.trim();
  return label.charAt(0).toUpperCase() + label.slice(1);
};

const adjacentMonth = (month: string, offset: number) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

const compactEuros = (value: number) =>
  `${new Intl.NumberFormat("es-ES", {
    notation: "compact",
    maximumFractionDigits: 0,
  }).format(value)} €`;

function DashboardSkeleton({ rows = 1 }: { rows?: number }) {
  return (
    <div className="dashboard-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}

interface DashboardSummary {
  customers: number;
  pendingImports: number;
  failedImports: number;
  pendingNotes: number;
  pendingNotesTotal: string;
  issuedInvoices: number;
  finance: FinanceSummary;
  monthly: MonthlyFinanceSummary[];
  recentInvoices: Invoice[];
}

const isPreview =
  import.meta.env.VITE_DEMO === "1" ||
  (typeof window !== "undefined" &&
    (window.location.search.includes("demo=1") ||
      window.location.hostname.endsWith(".vercel.app")));

const previewSummary: DashboardSummary = {
  customers: 18,
  pendingImports: 1,
  failedImports: 0,
  pendingNotes: 3,
  pendingNotesTotal: "215.40",
  issuedInvoices: 14,
  finance: {
    sales: "3420.00",
    purchases: "1540.30",
    recurring: "310.00",
    balance: "1569.70",
    deliveryNotes: "215.40",
    balanceWithDeliveryNotes: "1785.10",
    stockKg: "1260",
    potentialRevenue: "2016.00",
    criticalStockProducts: 2,
    receivables: "545.00",
    overdueReceivables: "320.00",
    payables: "425.00",
  },
  monthly: [
    { month: "2026-02", sales: "2380", purchases: "1210", recurring: "290", balance: "880" },
    { month: "2026-03", sales: "2760", purchases: "1320", recurring: "305", balance: "1135" },
    { month: "2026-04", sales: "3010", purchases: "1440", recurring: "305", balance: "1265" },
    { month: "2026-05", sales: "2890", purchases: "1360", recurring: "310", balance: "1220" },
    { month: "2026-06", sales: "3180", purchases: "1490", recurring: "310", balance: "1380" },
    { month: "2026-07", sales: "3420", purchases: "1540.30", recurring: "310", balance: "1569.70" },
  ],
  recentInvoices: [
    {
      id: "preview-105",
      contactId: "preview-customer-1",
      number: 105,
      series: "FAC",
      issueDate: "2026-07-25",
      dueDate: "2026-08-09",
      operationStartDate: "2026-07-16",
      operationEndDate: "2026-07-31",
      deliveryDates: [],
      paymentTerms: null,
      generalInformation: null,
      status: "issued",
      paymentStatus: "unpaid",
      paidTotal: "0",
      balanceDue: "416",
      notes: null,
      subtotal: "400",
      taxTotal: "16",
      total: "416",
      sourceType: "manual",
      contactLegalName: "Bar Restaurante Ejemplo",
      contactTaxId: "TEST-B-0001",
      contactAddress: {},
    },
    {
      id: "preview-104",
      contactId: "preview-customer-2",
      number: 104,
      series: "FAC",
      issueDate: "2026-07-20",
      dueDate: "2026-08-04",
      operationStartDate: "2026-07-01",
      operationEndDate: "2026-07-15",
      deliveryDates: [],
      paymentTerms: null,
      generalInformation: null,
      status: "issued",
      paymentStatus: "paid",
      paidTotal: "250",
      balanceDue: "0",
      notes: null,
      subtotal: "240.38",
      taxTotal: "9.62",
      total: "250",
      sourceType: "manual",
      contactLegalName: "Pollería Pepe",
      contactTaxId: "TEST-B-0002",
      contactAddress: {},
    },
    {
      id: "preview-103",
      contactId: "preview-customer-3",
      number: 103,
      series: "FAC",
      issueDate: "2026-07-18",
      dueDate: "2026-08-02",
      operationStartDate: "2026-07-01",
      operationEndDate: "2026-07-15",
      deliveryDates: [],
      paymentTerms: null,
      generalInformation: null,
      status: "issued",
      paymentStatus: "partial",
      paidTotal: "200",
      balanceDue: "120",
      notes: null,
      subtotal: "307.69",
      taxTotal: "12.31",
      total: "320",
      sourceType: "manual",
      contactLegalName: "Carnicería Luis",
      contactTaxId: "TEST-B-0003",
      contactAddress: {},
    },
  ],
};

export function DashboardPage() {
  const partner = useIsPartner();
  const minMonth = partner ? PARTNER_HISTORY_FROM.slice(0, 7) : "";
  const [selectedMonth, setSelectedMonth] = useState(
    () => currentPeriod("month").month,
  );
  // Un socio no puede ir a meses anteriores al corte (la API también lo impide).
  const goToMonth = (month: string) =>
    setSelectedMonth(minMonth && month < minMonth ? minMonth : month);
  const selectedRange = periodRange({
    ...currentPeriod("month"),
    month: selectedMonth,
  });
  const summary = useQuery({
    queryKey: ["dashboard-summary", selectedMonth, partner],
    enabled: !isPreview,
    queryFn: async (): Promise<DashboardSummary> => {
      const [customers, imports, notes, invoices, finance, monthly] = await Promise.all([
        contactsApi.list({ isActive: true, pageSize: 1 }),
        partner
          ? Promise.resolve({ items: [] } as unknown as Awaited<ReturnType<typeof importsApi.list>>)
          : importsApi.list(1, 100),
        deliveryNotesApi.list({ pendingInvoice: true, pageSize: 100 }),
        invoicesApi.list({
          pageSize: 100,
          from: selectedRange.from,
          to: selectedRange.to,
        }),
        financeApi.summary(selectedRange.from, selectedRange.to),
        financeApi.monthlySummary(6),
      ]);

      return {
        customers: customers.total,
        pendingImports: imports.items.filter((item) =>
          ["pending", "validated", "importing"].includes(item.status),
        ).length,
        failedImports: imports.items.filter((item) => item.status === "failed").length,
        pendingNotes: notes.total,
        pendingNotesTotal: String(
          notes.items.reduce((sum, note) => sum + Number(note.subtotal), 0),
        ),
        issuedInvoices: invoices.items.filter((invoice) => invoice.status === "issued").length,
        finance,
        monthly,
        recentInvoices: invoices.items
          .sort((a, b) => b.issueDate.localeCompare(a.issueDate))
          .slice(0, 3),
      };
    },
  });

  const data = isPreview ? previewSummary : summary.data;
  // El balance grande es el real (facturas + albaranes); el legal, sin albaranes, va debajo.
  const result = Number(data?.finance.balanceWithDeliveryNotes ?? 0);

  return (
    <div className="page dashboard-page dashboard-premium">
      <header className="dashboard-topbar dashboard-topbar--minimal">
        <h1>Resumen</h1>
        {partner && <PartnerWelcome />}
      </header>

      {summary.isLoading && !isPreview ? (
        <DashboardSkeleton />
      ) : summary.isError && !isPreview ? (
        <div className="inline-error" role="alert">
          Error al cargar el resumen.
          <button type="button" onClick={() => void summary.refetch()}>
            Reintentar
          </button>
        </div>
      ) : (
        <section className="result-card balance-card" aria-busy={summary.isLoading}>
          <div className="balance-card__top">
            <div className="dashboard-month-nav" aria-label="Cambiar mes del resumen">
              <button
                type="button"
                onClick={() => goToMonth(adjacentMonth(selectedMonth, -1))}
                disabled={Boolean(minMonth) && selectedMonth <= minMonth}
                aria-label="Mes anterior"
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <label className="dashboard-month-picker dashboard-month-picker--ticket">
                <span className="sr-only">Mes del resumen</span>
                <span aria-hidden="true">{monthPickerLabel(selectedMonth)}</span>
                <input
                  type="month"
                  value={selectedMonth}
                  min={minMonth || undefined}
                  onChange={(event) => {
                    if (event.target.value) goToMonth(event.target.value);
                  }}
                  aria-label="Mes del resumen"
                />
              </label>
              <button
                type="button"
                onClick={() => goToMonth(adjacentMonth(selectedMonth, 1))}
                aria-label="Mes siguiente"
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="balance-card__main">
            <small className="balance-card__label">Resultado de {monthLabel(selectedMonth)} · balance real</small>
            <strong className={`balance-card__amount ${result >= 0 ? "is-positive" : "is-negative"}`}>
              {data ? <AnimatedMoney value={data.finance.balanceWithDeliveryNotes} /> : "—"}
            </strong>
            <small className="balance-card__legal">
              Legal, sin albaranes <b>{data ? formatMoney(data.finance.balance) : "—"}</b>
            </small>
          </div>
          {data && (() => {
            const sales = Number(data.finance.sales) + Number(data.finance.deliveryNotes);
            const costs = Number(data.finance.purchases) + Number(data.finance.recurring);
            const ratio = sales > 0 ? Math.min(100, Math.round((costs / sales) * 100)) : costs > 0 ? 100 : 0;
            return (
              <div className="balance-card__rows">
                <div className="balance-card__row balance-card__row--sales"><span>Ventas <small>facturas + albaranes</small></span><b>{formatMoney(String(sales))}</b></div>
                <div className="balance-card__row balance-card__row--costs"><span>Compras y gastos</span><b>{formatMoney(String(costs))}</b></div>
                <div className="balance-card__bar" role="img" aria-label={`Los gastos son el ${ratio}% de las ventas`}>
                  <i style={{ width: `${ratio}%` }} />
                  <small>Gastos = {ratio}% de lo vendido</small>
                </div>
                <div className="balance-card__row balance-card__row--due"><span>Pendiente de cobro</span><b>{formatMoney(data.finance.receivables)}</b></div>
              </div>
            );
          })()}
          {data && (
            <details className="result-card__breakdown">
              <summary>Cómo sale este resultado</summary>
              <dl>
                <div><dt>Facturas emitidas</dt><dd>{formatMoney(data.finance.sales)}</dd></div>
                <div><dt>+ Albaranes sin facturar</dt><dd>{formatMoney(data.finance.deliveryNotes)}</dd></div>
                <div className="is-total"><dt>= Ventas</dt><dd>{formatMoney(String(Number(data.finance.sales) + Number(data.finance.deliveryNotes)))}</dd></div>
                <div><dt>− Compras confirmadas</dt><dd>{formatMoney(data.finance.purchases)}</dd></div>
                <div><dt>− Gastos fijos del mes</dt><dd>{formatMoney(data.finance.recurring)}</dd></div>
                <div className="is-total"><dt>= Resultado</dt><dd>{formatMoney(data.finance.balanceWithDeliveryNotes)}</dd></div>
              </dl>
              {(() => {
                const nc = data.finance.notCounted;
                const rows = nc
                  ? ([["compras en borrador", nc.purchaseDrafts, "/gastos"], ["facturas en borrador", nc.invoiceDrafts, "/ventas"], ["albaranes en borrador", nc.noteDrafts, "/ventas"]] as const).filter(([, item]) => item.count > 0)
                  : [];
                return rows.length ? (
                  <p role="status">
                    <b>Sin contar todavía:</b>{" "}
                    {rows.map(([label, item], index) => (
                      <span key={label}>{index ? " · " : ""}{item.count} {label} ({formatMoney(item.total)})</span>
                    ))}
                    . No entran en el resultado hasta que los confirmes o emitas.
                  </p>
                ) : null;
              })()}
              <p>Las facturas y las compras llevan IVA. Los albaranes van sin IVA: solo lo llevarán si pasan a factura, y entonces cuentan una sola vez, como factura.</p>
            </details>
          )}
        </section>
      )}

      {/* Socios: el balance va arriba del todo y, justo debajo, los pedidos y las tareas. */}
      {partner && <WorkspaceBlocks afterOrders={<><PortalOrdersInbox compact /><StockQuick /><CustomerBoard /></>} />}

      <section className="dashboard-actions" aria-label="Acciones principales">
        <div className="dashboard-actions__featured">
          <Link className="dashboard-action dashboard-action--primary" to="/ventas/nuevo/factura">
            <Plus aria-hidden="true" />
            <span><strong>Nueva factura</strong></span>
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link className="dashboard-action dashboard-action--primary" to="/ventas/nuevo/albaran">
            <ScrollText aria-hidden="true" />
            <span><strong>Nuevo albarán</strong></span>
            <ArrowRight aria-hidden="true" />
          </Link>
          {!partner && (
            <Link className="dashboard-action dashboard-action--purchase" to="/gastos/nuevo">
              <ReceiptText aria-hidden="true" />
              <span><strong>Registrar compra</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
        </div>
      </section>

      {/* Maestro: balance, pedidos, tareas y, debajo, lo pendiente (facturas, albaranes, stock). */}
      {!partner && <WorkspaceBlocks afterOrders={<><PortalOrdersInbox compact /><StockQuick /><CustomerBoard /></>} />}

      <section className="dashboard-section attention-premium">
        <div className="dashboard-section__heading">
          <h2>Pendientes</h2>
        </div>
        <div className="attention-list">
          {summary.isLoading && !isPreview ? (
            <DashboardSkeleton rows={2} />
          ) : Number(data?.finance.overdueReceivables ?? 0) > 0 && (
            <Link to={partner ? "/ventas" : "/cobros"} className="attention-row attention-row--danger">
              <CircleAlert aria-hidden="true" />
              <span><strong>{formatMoney(data?.finance.overdueReceivables ?? "0")} vencidos</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {Number(data?.finance.receivables ?? 0) > Number(data?.finance.overdueReceivables ?? 0) && (
            <Link to="/ventas" className="attention-row">
              <WalletCards aria-hidden="true" />
              <span><strong>{formatMoney(String(Number(data?.finance.receivables ?? 0) - Number(data?.finance.overdueReceivables ?? 0)))} pendiente de cobro</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {Boolean(data?.pendingNotes) && (
            <Link to="/ventas" className="attention-row">
              <FileText aria-hidden="true" />
              <span><strong>{data?.pendingNotes} {data?.pendingNotes === 1 ? "albarán" : "albaranes"} sin facturar · {formatMoney(data?.pendingNotesTotal ?? "0")}</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {!partner && Boolean(data?.pendingImports) && (
            <Link to="/importar" className="attention-row">
              <CircleAlert aria-hidden="true" />
              <span><strong>{data?.pendingImports} importación pendiente</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {!partner && Boolean(data?.finance.criticalStockProducts) && (
            <Link to="/stock" className="attention-row attention-row--danger">
              <Package aria-hidden="true" />
              <span><strong>{data?.finance.criticalStockProducts} producto{data?.finance.criticalStockProducts === 1 ? "" : "s"} sin stock</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {Boolean(data?.failedImports) && (
            <Link to="/importar" className="attention-row attention-row--danger">
              <CircleAlert aria-hidden="true" />
              <span><strong>{data?.failedImports} importación{data?.failedImports === 1 ? "" : "es"} con error</strong></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          )}
          {!summary.isLoading &&
            !Number(data?.finance.receivables ?? 0) &&
            !data?.finance.criticalStockProducts &&
            !data?.pendingNotes &&
            !data?.pendingImports &&
            !data?.failedImports && (
              <p className="dashboard-all-clear">Sin pendientes</p>
            )}
        </div>
      </section>


      <section className="dashboard-section recent-premium">
        <div className="dashboard-section__heading">
          <h2>Actividad reciente</h2>
          <Link to="/ventas">Ver todas</Link>
        </div>
        <div className="premium-document-list">
          {summary.isLoading && !isPreview ? (
            <DashboardSkeleton rows={3} />
          ) : !data?.recentInvoices.length ? (
            <p className="empty-copy">Sin facturas</p>
          ) : null}
          {data?.recentInvoices.map((item) => (
            <Link key={item.id} to={`/ventas/facturas/${item.id}`}>
              <span className="document-symbol"><FileText aria-hidden="true" /></span>
              <span className="document-main">
                <strong>{item.contactLegalName}</strong>
                <small>{item.number ? `${item.series}-${item.number}` : "Borrador"} · {formatDate(item.issueDate)}</small>
              </span>
              <span className="document-amount">
                <strong>{formatMoney(item.total)}</strong>
                <small className={`payment-${item.paymentStatus ?? "unpaid"}`}>
                  {item.paymentStatus === "paid"
                    ? "Pagada"
                    : item.paymentStatus === "partial"
                      ? "Parcial"
                      : item.paymentStatus === "overdue"
                        ? "Vencida"
                        : "Pendiente"}
                </small>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <details className="dashboard-insights">
        <summary><span><strong>Indicadores</strong></span><ArrowRight aria-hidden="true" /></summary>
        <div className="insight-grid">
          <article><span>Stock</span><strong>{data?.finance.stockKg ?? "—"} kg</strong><small>{data ? formatMoney(data.finance.potentialRevenue) : "—"} potencial</small></article>
          <article><span>Proveedores pendientes</span><strong>{data ? formatMoney(data.finance.payables) : "—"}</strong></article>
          <article><span>Clientes activos</span><strong>{data?.customers ?? "—"}</strong><small>{data?.issuedInvoices ?? "—"} facturas emitidas</small></article>
        </div>
        {data?.monthly.length ? (
          <div className="premium-chart" aria-label="Ingresos y balance por mes">
            <ResponsiveContainer width="100%" height={220}>
              <ComposedChart
                data={data.monthly.map((row) => ({
                  label: monthLabel(row.month),
                  Ingresos: Number(row.sales) + Number(row.deliveryNotes ?? 0),
                  Balance: Number(row.balanceWithDeliveryNotes ?? row.balance),
                }))}
                margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} width={48} tick={{ fill: "var(--muted)", fontSize: 10 }} tickFormatter={compactEuros} />
                <Tooltip formatter={(value) => formatMoney(String(value))} contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: "14px", color: "var(--ink)" }} />
                <Bar dataKey="Ingresos" fill="var(--chart-income)" radius={[5, 5, 0, 0]} maxBarSize={20} />
                <Line type="monotone" dataKey="Balance" stroke="var(--chart-balance)" strokeWidth={2.5} dot={{ r: 3, fill: "var(--chart-balance)", strokeWidth: 0 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : null}
      </details>

      {!partner && (
        <section className="dashboard-tools" aria-label="Herramientas">
          <Link to="/contactos/nuevo?tipo=customer"><Building2 aria-hidden="true" /><span>Nuevo cliente</span></Link>
          <Link to="/productos/nuevo"><Package aria-hidden="true" /><span>Nuevo producto</span></Link>
          <Link to="/stock"><TrendingUp aria-hidden="true" /><span>Stock</span></Link>
        </section>
      )}
    </div>
  );
}
