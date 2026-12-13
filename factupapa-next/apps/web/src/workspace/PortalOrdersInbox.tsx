import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { portalAdminApi, type PortalAdminOrder } from "../api/portalAdmin";
import { DELIVERERS, type Deliverer } from "../api/workspace";
import { askText } from "../ui/dialogs";
import { useToast } from "../ui/ToastProvider";
import { formatMoney } from "../utils/format";
import { resizeToJpegBase64 } from "../utils/imageResize";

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
        Para el {dayText(order.deliveryDate)} · horario orientativo: {order.timeText || "—"} h ·{" "}
        {order.wantsInvoice ? "quiere factura" : "solo albarán"}
      </p>
      <ul>
        {order.lines.map((line, index) => (
          <li key={index}>{Number(line.quantity)} {line.unit === "kg" ? "kg" : line.unit === "bolsa" ? "bolsas" : "uds"} · {line.description}{line.priceOnRequest ? " · precio a consultar" : ""}</li>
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

/** Qué productos pueden pedir los clientes hoy: un toque marca «agotado» (se ve, pero no se puede pedir). */
export function PortalAvailability() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ["portalAdmin", "availability"], queryFn: () => portalAdminApi.availability(), retry: false });
  const toggle = useMutation({
    mutationFn: (item: { productId: string; unavailable: boolean }) => portalAdminApi.setAvailable(item.productId, item.unavailable),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portalAdmin", "availability"] }),
    onError: () => toast.show("No se pudo cambiar."),
  });
  const photo = useMutation({
    mutationFn: async ({ productId, file }: { productId: string; file: File }) => portalAdminApi.setImage(productId, await resizeToJpegBase64(file)),
    onSuccess: () => { toast.show("Foto guardada."); return queryClient.invalidateQueries({ queryKey: ["portalAdmin", "availability"] }); },
    onError: () => toast.show("No se pudo subir la foto. Prueba con otra."),
  });
  const dropPhoto = useMutation({
    mutationFn: (productId: string) => portalAdminApi.removeImage(productId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portalAdmin", "availability"] }),
  });
  const items = list.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section className="portal-inbox" aria-label="Disponibilidad en el portal">
      <h2>Disponibilidad en el portal</h2>
      <p className="form-hint">Toca un producto para marcarlo como agotado: los clientes lo verán «Agotado hoy» y no podrán pedirlo.</p>
      <div className="portal-avail">
        {items.map((item) => (
          <div key={item.productId} className="portal-avail__row">
            <button
              type="button"
              aria-pressed={item.unavailable}
              className={`compact-action${item.unavailable ? " compact-action--danger" : ""}`}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ productId: item.productId, unavailable: item.unavailable })}
            >
              {item.unavailable ? "✕ " : "✓ "}{item.name}
            </button>
            <label className="compact-action portal-avail__photo">
              {item.hasImage ? "📷 Cambiar foto" : "📷 Añadir foto"}
              <input type="file" accept="image/*" hidden disabled={photo.isPending} onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) photo.mutate({ productId: item.productId, file });
              }} />
            </label>
            {item.hasImage && <button type="button" className="compact-action" aria-label={`Quitar la foto de ${item.name}`} onClick={() => dropPhoto.mutate(item.productId)}>🗑</button>}
          </div>
        ))}
      </div>
    </section>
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
