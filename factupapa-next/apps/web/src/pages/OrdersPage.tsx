import { useQuery } from "@tanstack/react-query";
import { Plus, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import { ordersApi } from "../api/workspace";
import { EmptyState } from "../ui/EmptyState";
import { PortalAvailability, PortalIncidentsInbox, PortalOrdersInbox, PortalPaymentForm, usePortalIncidentsOpen, usePortalPending } from "../workspace/PortalOrdersInbox";
import { NewOrderForm } from "../workspace/NewOrderForm";
import { OrderCard } from "../workspace/OrderCard";
import { groupOrders, longDayLabel } from "../workspace/helpers";
import { todayLocal } from "../utils/format";

export function OrdersPage() {
  const [tab, setTab] = useState<"portal" | "pending" | "delivered" | "cancelled">("pending");
  const portalPending = usePortalPending();
  const incidentsOpen = usePortalIncidentsOpen();
  const [creating, setCreating] = useState(false);
  const orders = useQuery({ queryKey: ["orders", tab], queryFn: () => ordersApi.list(tab === "portal" ? "pending" : tab), enabled: tab !== "portal" });
  const items = orders.data?.items ?? [];
  const today = todayLocal();

  return (
    <div className="page workspace-page">
      <header className="page-heading page-heading--with-action">
        <div>
          <h1>Pedidos</h1>
          <p className="form-hint">Apunta lo que se ha hecho cada día. Un pedido hecho sigue aquí hasta que se marque como entregado.</p>
        </div>
        {!creating && (
          <div className="workspace-block__actions">
            <Link className="compact-action" to="/reparto">
              <Truck aria-hidden="true" /> Reparto de hoy
            </Link>
            <button type="button" className="compact-action" onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> Nuevo
            </button>
          </div>
        )}
      </header>

      {creating && <NewOrderForm onDone={() => setCreating(false)} />}

      <div className="segmented" role="tablist" aria-label="Estado de los pedidos">
        <button type="button" role="tab" aria-selected={tab === "portal"} className={tab === "portal" ? "active" : ""} onClick={() => setTab("portal")}>
          Del portal{(portalPending.data?.pending ?? 0) + (incidentsOpen.data?.open ?? 0) ? ` (${(portalPending.data?.pending ?? 0) + (incidentsOpen.data?.open ?? 0)})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "pending"} className={tab === "pending" ? "active" : ""} onClick={() => setTab("pending")}>
          Pendientes
        </button>
        <button type="button" role="tab" aria-selected={tab === "delivered"} className={tab === "delivered" ? "active" : ""} onClick={() => setTab("delivered")}>
          Entregados
        </button>
        <button type="button" role="tab" aria-selected={tab === "cancelled"} className={tab === "cancelled" ? "active" : ""} onClick={() => setTab("cancelled")}>
          Cancelados
        </button>
      </div>

      {tab === "portal" ? (
        <><PortalIncidentsInbox /><PortalOrdersInbox /><PortalAvailability /><PortalPaymentForm /></>
      ) : orders.isLoading ? (
        <p className="form-hint">Cargando pedidos…</p>
      ) : orders.isError ? (
        <div className="inline-error" role="alert">
          No se pudieron cargar los pedidos.
          <button type="button" onClick={() => void orders.refetch()}>
            Reintentar
          </button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={tab === "pending" ? "No hay pedidos pendientes" : tab === "delivered" ? "Aún no hay pedidos entregados" : "No hay pedidos cancelados"}
          description={
            tab === "pending"
              ? "Cuando un bar pida patatas, apúntalo aquí con «Nuevo»."
              : tab === "delivered"
                ? "Aquí quedan los pedidos hechos y entregados. Se pueden seguir corrigiendo."
                : "Los pedidos cancelados se pueden reabrir desde aquí."
          }
        />
      ) : (
        <div className="order-list">
          {groupOrders(items).map((group) => {
            const count = group.clients.reduce((sum, client) => sum + client.orders.length, 0);
            const late = tab === "pending" && group.date !== null && group.date < today;
            return (
              <section key={group.date ?? "sin-fecha"} className="order-day" aria-label={group.date ? longDayLabel(group.date) : "Sin fecha de entrega"}>
                <h2 className={`order-day__title${late ? " is-late" : ""}`}>
                  {group.date ? longDayLabel(group.date) : "Sin fecha de entrega"}
                  {late ? " · atrasado" : group.date === today ? " · hoy" : ""}
                  <small>{count === 1 ? "1 pedido" : `${count} pedidos`}</small>
                </h2>
                {group.clients.map((client) => (
                  <div key={client.contactId} className="order-client">
                    {client.orders.length > 1 && (
                      <h3 className="order-client__title">
                        {client.name} <small>{client.orders.length} pedidos</small>
                      </h3>
                    )}
                    {client.orders.map((order) => (
                      <OrderCard key={order.id} order={order} />
                    ))}
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
