import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Search,
  Tag,
  RotateCcw,
  Trash2,
  ReceiptText,
  WalletCards,
} from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { accountsApi, contactsApi, pricingApi } from "../api/services";
import type { EffectiveProduct } from "../api/types";
import { PriceDialog } from "../pricing/PriceDialog";
import { AddressLine } from "../ui/AddressLine";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { LoadingScreen } from "../ui/LoadingScreen";
import { useToast } from "../ui/ToastProvider";
import { formatMoney, unitLabel } from "../utils/format";
import { askConfirm } from "../ui/dialogs";
import { PeopleSection } from "../contacts/PeopleSection";
import { CustomerInsightsCard } from "../contacts/CustomerInsightsCard";
import { PortalAccessCard } from "../contacts/PortalAccessCard";

export function ContactDetailPage() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<EffectiveProduct | null>(null);
  const contact = useQuery({
    queryKey: ["contact", id],
    queryFn: () => contactsApi.get(id),
  });
  const prices = useQuery({
    queryKey: ["prices", id, search],
    queryFn: () =>
      pricingApi.list(id, { search: search || undefined, pageSize: 100 }),
    enabled: contact.isSuccess,
  });
  const account = useQuery({
    queryKey: ["customer-account", id],
    queryFn: () => accountsApi.customer(id),
    enabled: contact.data?.type !== "supplier",
  });
  const refreshContact = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["contacts"] }),
      queryClient.invalidateQueries({ queryKey: ["contact", id] }),
      queryClient.invalidateQueries({ queryKey: ["sales-filter-contacts"] }),
    ]);
  // Inactivo no es borrar: el contacto, sus facturas y sus datos fiscales se conservan y se puede reactivar.
  const deactivate = useMutation({
    mutationFn: () => contactsApi.deactivate(id),
    onSuccess: async () => {
      await refreshContact();
      toast.show("Pasado a inactivo. Puedes reactivarlo cuando quieras.");
    },
  });
  const reactivate = useMutation({
    mutationFn: () => contactsApi.update(id, { isActive: true }),
    onSuccess: async () => {
      await refreshContact();
      toast.show("Reactivado: ya aparece al crear facturas, albaranes y pedidos.");
    },
    onError: () => toast.show("No se pudo reactivar. Inténtalo de nuevo."),
  });
  if (contact.isLoading) return <LoadingScreen label="Cargando contacto" />;
  if (contact.isError || !contact.data)
    return (
      <div className="page">
        <EmptyState
          title="Contacto no disponible"
          description="No existe o no pertenece a tu empresa."
          action={<Link to="/catalogo/contactos">Volver al catálogo</Link>}
        />
      </div>
    );
  const item = contact.data;
  return (
    <div className="page detail-page">
      <header className="detail-header">
        <Link
          to="/catalogo/contactos"
          className="icon-button"
          aria-label="Volver"
        >
          <ArrowLeft />
        </Link>
        <div className="detail-header__title">
          <p className="eyebrow">
            {item.type === "both"
              ? "Cliente y proveedor"
              : item.type === "customer"
                ? "Cliente"
                : "Proveedor"}
          </p>
          <h1>{item.tradeName || item.legalName}</h1>
          <span
            className={`status ${item.isActive ? "status--active" : "status--inactive"}`}
          >
            {item.isActive ? "Activo" : "Inactivo"}
          </span>
        </div>
        <Link
          className="icon-button"
          to={`/contactos/${id}/editar`}
          aria-label="Editar contacto"
        >
          <Edit3 />
        </Link>
      </header>
      <section className="detail-card">
        <h2>Datos de contacto</h2>
        <dl className="detail-list">
          <div>
            <dt>
              <Tag />
              Nombre fiscal
            </dt>
            <dd>
              {item.legalName}
              {item.taxId && <small>{item.taxId}</small>}
            </dd>
          </div>
          <div>
            <dt>
              <Mail />
              Email
            </dt>
            <dd>
              {item.email ? (
                <a href={`mailto:${item.email}`}>{item.email}</a>
              ) : (
                "Sin email"
              )}
            </dd>
          </div>
          <div>
            <dt>
              <Phone />
              Teléfono
            </dt>
            <dd>
              {item.phone ? (
                <a href={`tel:${item.phone}`}>{item.phone}</a>
              ) : (
                "Sin teléfono"
              )}
            </dd>
          </div>
          <div>
            <dt>
              <MapPin />
              Dirección
            </dt>
            <dd>
              <AddressLine address={item.address} />
            </dd>
          </div>
        </dl>
        {item.notes && (
          <div className="notes">
            <strong>Notas</strong>
            <p>{item.notes}</p>
          </div>
        )}
      </section>
      <PeopleSection contactId={id} />
      {item.type !== "supplier" && (
        <section className="detail-card" aria-labelledby="payment-terms-title">
          <h2 id="payment-terms-title">Condiciones de pago</h2>
          <dl className="detail-list">
            <div>
              <dt>Aplicar en nuevas facturas</dt>
              <dd>{item.applyInvoiceDefaults ? "Sí" : "No"}</dd>
            </div>
            <div>
              <dt>Envía la factura por correo al cobrarla</dt>
              <dd>{item.autoEmailOnPaid ? (item.email ? "Sí" : "Sí, pero falta su email") : "No"}</dd>
            </div>
            <div>
              <dt>Días hasta vencimiento</dt>
              <dd>{item.applyInvoiceDefaults ? `${item.paymentTermsDays} días` : "—"}</dd>
            </div>
          </dl>
          {item.applyInvoiceDefaults && item.paymentTermsText && (
            <div className="notes">
              <strong>Texto de condiciones</strong>
              <p>{item.paymentTermsText}</p>
            </div>
          )}
        </section>
      )}
      <section aria-labelledby="prices-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Tarifa personalizada</p>
            <h2 id="prices-title">Precios para este contacto</h2>
          </div>
        </div>
        <label className="search-box">
          <Search />
          <span className="sr-only">Buscar productos</span>
          <input
            type="search"
            placeholder="Buscar producto"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        {prices.isLoading && <div className="skeleton-card" />}
        {prices.isError && (
          <div className="inline-error" role="alert">
            No se han podido cargar los precios.{" "}
            <button onClick={() => void prices.refetch()}>Reintentar</button>
          </div>
        )}
        {prices.data?.items.length === 0 && (
          <EmptyState
            title="No hay productos"
            description="Crea productos en el catálogo para asignar precios."
          />
        )}
        <div className="price-list">
          {prices.data?.items.map((product) => (
            <button
              key={product.id}
              className="price-row"
              onClick={() => setEditing(product)}
            >
              <span>
                <strong>{product.name}</strong>
                <small>{product.sku || unitLabel(product.unit)}</small>
              </span>
              <span className="price-row__value">
                <strong>{formatMoney(product.effectivePrice)}</strong>
                <small
                  className={product.specificPrice ? "specific" : "general"}
                >
                  {product.specificPrice ? "Específico" : "General"}
                </small>
              </span>
            </button>
          ))}
        </div>
      </section>
      {item.type !== "supplier" && <CustomerInsightsCard contactId={id} />}
      {item.type !== "supplier" && <PortalAccessCard contactId={id} contactName={item.tradeName || item.legalName} />}
      {item.type !== "supplier" && (
        <section className="customer-account" aria-labelledby="account-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Cuenta del cliente</p>
              <h2 id="account-title">Facturación y deuda</h2>
            </div>
            <Link className="compact-action" to={`/ventas/nuevo/factura?contactId=${id}`}>
              <ReceiptText /> Facturar
            </Link>
          </div>
          <div className="metric-grid metric-grid--compact">
            <article><span>Facturado</span><strong>{formatMoney(account.data?.invoicedTotal ?? "0")}</strong></article>
            <article><span>Cobrado</span><strong>{formatMoney(account.data?.paidTotal ?? "0")}</strong></article>
            <article className={Number(account.data?.outstandingTotal ?? 0) > 0 ? "metric-warning" : ""}>
              <span>Pendiente</span><strong>{formatMoney(account.data?.outstandingTotal ?? "0")}</strong>
            </article>
            <article className={Number(account.data?.overdueTotal ?? 0) > 0 ? "metric-danger" : ""}>
              <span>Vencido</span><strong>{formatMoney(account.data?.overdueTotal ?? "0")}</strong>
            </article>
          </div>
          <div className="account-history">
            {account.data?.invoices.slice(0, 8).map((invoice) => (
              <Link key={invoice.id} to={`/ventas/facturas/${invoice.id}`}>
                <span><strong>{invoice.series}-{invoice.number}</strong><small>{invoice.issueDate}</small></span>
                <span><strong>{formatMoney(invoice.balanceDue ?? invoice.total)}</strong>
                  <small className={`payment-state payment-state--${invoice.paymentStatus}`}>
                    {({unpaid:"Pendiente",partial:"Parcial",paid:"Pagada",overdue:"Vencida"} as const)[invoice.paymentStatus ?? "unpaid"]}
                  </small>
                </span>
              </Link>
            ))}
            {!account.isLoading && !account.data?.invoices.length && <p className="empty-copy">Todavía no hay facturas.</p>}
          </div>
          {!!account.data?.topProducts.length && (
            <div className="top-products">
              <h3>Productos habituales</h3>
              {account.data.topProducts.map((product) => (
                <p key={`${product.productId}-${product.name}`}><span>{product.name}</span><strong>{formatMoney(product.total)}</strong></p>
              ))}
            </div>
          )}
          {!!account.data?.payments.length && (
            <details>
              <summary><WalletCards /> Ver últimos cobros</summary>
              {account.data.payments.slice(0, 10).map((payment) => (
                <p key={payment.id}><span>{new Date(payment.paidAt).toLocaleDateString("es-ES")}</span><strong>{formatMoney(payment.amount)}</strong></p>
              ))}
            </details>
          )}
        </section>
      )}
      {!item.isActive && (
        <section className="detail-card" aria-label="Contacto inactivo">
          <p>
            <strong>Inactivo.</strong> No aparece al crear facturas, albaranes, pedidos ni compras. Sus facturas,
            cobros y datos fiscales se conservan tal cual.
          </p>
          <Button variant="secondary" icon={<RotateCcw />} busy={reactivate.isPending} onClick={() => reactivate.mutate()}>
            Reactivar
          </Button>
        </section>
      )}
      {item.isActive && (
        <Button
          variant="secondary"
          icon={<Trash2 />}
          busy={deactivate.isPending}
          onClick={async () => {
            const pending = Number(account.data?.outstandingTotal ?? 0);
            const warning = pending > 0 ? ` Tiene ${formatMoney(String(pending))} pendiente de cobro, que seguirá apareciendo en Cuentas.` : "";
            if (
              await askConfirm(
                `¿Pasar a inactivo? No se borra nada: sus facturas, cobros y datos fiscales se conservan y podrás reactivarlo si vuelve.${warning}`,
              )
            )
              deactivate.mutate();
          }}
        >
          Pasar a inactivo
        </Button>
      )}
      {editing && (
        <PriceDialog
          contactId={id}
          product={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
