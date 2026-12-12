import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { portalAdminApi, SLOT_TEXT, type PortalAdminOrder } from "../api/portalAdmin";
import { DELIVERERS, type Deliverer } from "../api/workspace";
import { askText } from "../ui/dialogs";
import { useToast } from "../ui/ToastProvider";
import { formatMoney } from "../utils/format";

const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });

export function usePortalPending() {
  return useQuery({ queryKey: ["portalAdmin", "count"], queryFn: () => portalAdminApi.count(), refetchInterval: 30_000, retry: false });
}

function PendingCard({ order }: { order: PortalAdminOrder }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [deliverer, setDeliverer] = useState<Deliverer | "">("");
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["portalAdmin"] });
    await queryClient.invalidateQueries({ queryKey: ["orders"] });
  };
  const confirm = useMutation({
    mutationFn: () => portalAdminApi.confirm(order.id, deliverer || null),
    onSuccess: async () => { await refresh(); toast.show("Pedido confirmado: ya está en Pedidos y en el reparto."); },
    onError: () => toast.show("No se pudo confirmar. Puede que ya lo haya hecho otra persona."),
  });
  const reject = useMutation({
    mutationFn: (reason: string) => portalAdminApi.reject(order.id, reason),
    onSuccess: async () => { await refresh(); toast.show("Pedido rechazado. El cliente verá el motivo."); },
    onError: () => toast.show("No se pudo rechazar."),
  });
  return (
    <article className="portal-inbox__card">
      <header>
        <strong>{order.contactName}</strong>
        <span>{formatMoney(order.total)} IVA incl.</span>
      </header>
      <p className="form-hint">
        Para el {dayText(order.deliveryDate)} · franja orientativa: {order.slots.map((slot) => SLOT_TEXT[slot] ?? slot).join(", ") || "—"} h ·{" "}
        {order.wantsInvoice ? "quiere factura" : "solo albarán"}
      </p>
      <ul>
        {order.lines.map((line, index) => (
          <li key={index}>{Number(line.quantity)} {line.unit === "kg" ? "kg" : line.unit === "bolsa" ? "bolsas" : "uds"} · {line.description}</li>
        ))}
      </ul>
      {order.notes && <p className="portal-inbox__note">«{order.notes}»</p>}
      <div className="portal-inbox__actions">
        <select value={deliverer} onChange={(e) => setDeliverer(e.target.value as Deliverer | "")} aria-label="Quién lo reparte">
          <option value="">Reparte: sin asignar</option>
          {DELIVERERS.map((name) => <option key={name} value={name}>Reparte: {name}</option>)}
        </select>
        <button type="button" className="compact-action" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
          <Check aria-hidden="true" /> Confirmar
        </button>
        <button type="button" className="compact-action compact-action--danger" disabled={reject.isPending} onClick={async () => {
          const reason = await askText("Motivo para el cliente (opcional):");
          if (reason !== null) reject.mutate(reason);
        }}>
          <X aria-hidden="true" /> Rechazar
        </button>
      </div>
    </article>
  );
}

/** Pedidos enviados por los clientes desde el portal, pendientes de confirmar. */
export function PortalOrdersInbox({ compact = false }: { compact?: boolean }) {
  const orders = useQuery({
    queryKey: ["portalAdmin", "orders", "pending"],
    queryFn: () => portalAdminApi.orders("pending"),
    refetchInterval: 30_000,
    retry: false,
  });
  const items = orders.data?.items ?? [];
  if (compact && items.length === 0) return null;
  return (
    <section className="portal-inbox" aria-label="Pedidos del portal por confirmar">
      <h2>{items.length > 0 ? `🛒 ${items.length} ${items.length === 1 ? "pedido nuevo" : "pedidos nuevos"} por confirmar` : "Pedidos del portal"}</h2>
      {orders.isLoading && <p className="form-hint">Cargando…</p>}
      {!orders.isLoading && items.length === 0 && <p className="form-hint">No hay pedidos de clientes pendientes de confirmar.</p>}
      {items.map((order) => <PendingCard key={order.id} order={order} />)}
    </section>
  );
}
