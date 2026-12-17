import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { apiClient } from "../api/client";
import { portalAdminApi, type PortalAdminIncident, type PortalAdminOrder } from "../api/portalAdmin";
import { DELIVERERS, type Deliverer } from "../api/workspace";
import { askText } from "../ui/dialogs";
import { useToast } from "../ui/ToastProvider";
import { formatMoney } from "../utils/format";
import { resizeToSquareJpegBase64 } from "../utils/imageResize";

const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });

export function usePortalIncidentsOpen() {
  return useQuery({ queryKey: ["portalAdmin", "incidentCount"], queryFn: () => portalAdminApi.incidentCount(), refetchInterval: 30_000, retry: false });
}

const KIND_TEXT = { missing: "Falta mercancía", quality: "Problema de calidad", other: "Otro problema" } as const;

function IncidentCard({ item }: { item: PortalAdminIncident }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: (response: string) => portalAdminApi.resolveIncident(item.id, response),
    onSuccess: async () => {
      toast.show("Incidencia resuelta");
      await queryClient.invalidateQueries({ queryKey: ["portalAdmin"] });
    },
  });
  return (
    <article className="portal-inbox-card">
      <header><strong>{item.contactName}</strong> · {item.deliveryNoteLabel}</header>
      <p>{KIND_TEXT[item.kind]}: {item.note}</p>
      {item.hasPhoto && !photoUrl && (
        <button type="button" className="compact-action" onClick={async () => {
          const blob = await apiClient.download(`/portal-admin/incidents/${item.id}/photo`);
          setPhotoUrl(URL.createObjectURL(blob));
        }}>Ver foto</button>
      )}
      {photoUrl && <img src={photoUrl} alt="Foto de la incidencia" style={{ maxWidth: "100%", borderRadius: 8 }} />}
      {item.status === "resolved" ? <p className="form-hint">Resuelta: {item.response}</p> : (
        <button type="button" className="compact-action" disabled={resolve.isPending} onClick={async () => {
          const answer = await askText("Respuesta para el cliente:");
          if (answer) resolve.mutate(answer);
        }}><Check aria-hidden="true" /> Resolver</button>
      )}
    </article>
  );
}

export function PortalIncidentsInbox() {
  const incidents = useQuery({ queryKey: ["portalAdmin", "incidents"], queryFn: () => portalAdminApi.incidents("open"), refetchInterval: 30_000, retry: false });
  const items = incidents.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section className="portal-inbox" aria-label="Incidencias de clientes">
      <h2>⚠️ {items.length} {items.length === 1 ? "incidencia" : "incidencias"} de clientes</h2>
      {items.map((item) => <IncidentCard key={item.id} item={item} />)}
    </section>
  );
}

/** Datos bancarios que ven los clientes en Documentos → «Cómo pagar». Solo el maestro (a un socio la consulta le da 403 y no se muestra). */
export function PortalPaymentForm() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const info = useQuery({ queryKey: ["portalAdmin", "paymentInfo"], queryFn: () => portalAdminApi.paymentInfo(), retry: false });
  const [form, setForm] = useState({ holder: "", iban: "", bank: "", bizumPhone: "", instructions: "" });
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  if (info.data && !loaded) {
    const v = info.data.info;
    setForm({ holder: v?.holder ?? "", iban: v?.ibanFormatted ?? "", bank: v?.bank ?? "", bizumPhone: v?.bizumPhone ?? "", instructions: v?.instructions ?? "" });
    setLoaded(true);
  }
  const save = useMutation({
    mutationFn: () => portalAdminApi.savePaymentInfo({
      holder: form.holder.trim(), iban: form.iban,
      ...(form.bank.trim() ? { bank: form.bank.trim() } : {}),
      ...(form.bizumPhone.trim() ? { bizumPhone: form.bizumPhone.trim() } : {}),
      ...(form.instructions.trim() ? { instructions: form.instructions.trim() } : {}),
    }),
    onSuccess: async () => { toast.show("Datos de pago guardados"); await queryClient.invalidateQueries({ queryKey: ["portalAdmin", "paymentInfo"] }); },
  });
  if (info.isError || !info.data) return null;
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  return (
    <section className="portal-inbox" aria-label="Datos de pago para clientes">
      <h2>💶 Cómo te pagan los clientes {info.data.info ? "✓" : "(sin configurar)"}</h2>
      {!open ? (
        <button type="button" className="compact-action" onClick={() => setOpen(true)}>{info.data.info ? "Editar datos de pago" : "Configurar datos de pago"}</button>
      ) : (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
          <label>Titular de la cuenta<input value={form.holder} onChange={set("holder")} required maxLength={120} /></label>
          <label>IBAN<input value={form.iban} onChange={set("iban")} required placeholder="ES00 0000 0000 0000 0000 0000" autoCapitalize="characters" /></label>
          <label>Banco (opcional)<input value={form.bank} onChange={set("bank")} maxLength={80} /></label>
          <label>Bizum (opcional)<input value={form.bizumPhone} onChange={set("bizumPhone")} inputMode="tel" /></label>
          <label>Indicaciones (opcional)<textarea rows={2} value={form.instructions} onChange={set("instructions")} maxLength={500} placeholder="Ej.: pago a 7 días, o transferencia el día de la entrega" /></label>
          {save.isError && <p role="alert" className="form-hint">No se pudo guardar. Revisa el IBAN (se comprueban sus dígitos de control).</p>}
          <button type="submit" className="compact-action" disabled={save.isPending}>{save.isPending ? "Guardando…" : "Guardar"}</button>
        </form>
      )}
    </section>
  );
}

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
  const visibility = useMutation({
    mutationFn: (item: { productId: string; hidden: boolean }) => portalAdminApi.setVisible(item.productId, item.hidden),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portalAdmin", "availability"] }),
    onError: () => toast.show("No se pudo cambiar."),
  });
  const photo = useMutation({
    mutationFn: async ({ productId, file }: { productId: string; file: File }) => portalAdminApi.setImage(productId, await resizeToSquareJpegBase64(file)),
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
      <p className="form-hint">Toca un producto para marcarlo como agotado (los clientes lo verán «Agotado hoy»). «Ocultar» lo quita del portal por completo, útil para artículos internos. Lo que no es patata sale siempre «a consultar», sin precio asignado.</p>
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
            <button
              type="button"
              className="compact-action"
              aria-pressed={item.hidden}
              aria-label={item.hidden ? `Mostrar ${item.name} a los clientes` : `Ocultar ${item.name} a los clientes`}
              disabled={visibility.isPending}
              onClick={() => visibility.mutate({ productId: item.productId, hidden: item.hidden })}
            >{item.hidden ? "👁 Mostrar" : "🚫 Ocultar"}</button>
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
