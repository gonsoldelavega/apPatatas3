import { useQuery } from "@tanstack/react-query";
import { Plus, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import { ordersApi } from "../api/workspace";
import { EmptyState } from "../ui/EmptyState";
import { NewOrderForm } from "../workspace/NewOrderForm";
import { OrderCard } from "../workspace/OrderCard";
import { groupOrders, longDayLabel } from "../workspace/helpers";
import { todayLocal } from "../utils/format";

export function OrdersPage() {
  const [tab, setTab] = useState<"open" | "completed" | "cancelled">("open");
  const [creating, setCreating] = useState(false);
  const orders = useQuery({ queryKey: ["orders", tab], queryFn: () => ordersApi.list(tab) });
  const items = orders.data?.items ?? [];
  const today = todayLocal();

  return (
    <div className="page workspace-page">
      <header className="page-heading page-heading--with-action">
        <div>
          <h1>Pedidos</h1>
          <p className="form-hint">Apunta lo que se ha hecho cada día: el pedido va quedando por partes.</p>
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
        <button type="button" role="tab" aria-selected={tab === "open"} className={tab === "open" ? "active" : ""} onClick={() => setTab("open")}>
          Pendientes
        </button>
        <button type="button" role="tab" aria-selected={tab === "completed"} className={tab === "completed" ? "active" : ""} onClick={() => setTab("completed")}>
          Hechos
        </button>
        <button type="button" role="tab" aria-selected={tab === "cancelled"} className={tab === "cancelled" ? "active" : ""} onClick={() => setTab("cancelled")}>
          Cancelados
        </button>
      </div>

      {orders.isLoading ? (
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
          title={tab === "open" ? "No hay pedidos pendientes" : tab === "completed" ? "Aún no hay pedidos hechos" : "No hay pedidos cancelados"}
          description={
            tab === "open"
              ? "Cuando un bar pida patatas, apúntalo aquí con «Nuevo»."
              : tab === "completed"
                ? "Los pedidos completos aparecerán aquí. Se pueden seguir corrigiendo."
                : "Los pedidos cancelados se pueden reabrir desde aquí."
          }
        />
      ) : (
        <div className="order-list">
          {groupOrders(items).map((group) => {
            const count = group.clients.reduce((sum, client) => sum + client.orders.length, 0);
            const late = tab === "open" && group.date !== null && group.date < today;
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
