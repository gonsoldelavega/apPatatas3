import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  INCIDENT_KIND_TEXT, PortalApiError, STATE_LABEL, estimate, everyWeekday, euro, formatDate, isoWeekday, portalApi, portalSession, quantityText,
  type IncidentKind, type PortalDocuments, type PortalMe, type PortalOrder, type PortalProduct,
} from "../portal/portalApi";
import { resizeToJpegBase64 } from "../utils/imageResize";

const ERROR_TEXT: Record<string, string> = {
  portal_invalid_credentials: "Usuario o contraseña incorrectos.",
  portal_account_locked: "Demasiados intentos. Espera 15 minutos o pide una contraseña nueva.",
  portal_too_many_attempts: "Demasiados intentos. Espera unos minutos.",
  portal_date_not_allowed: "Esa fecha ya no está disponible. Elige otra.",
  portal_product_unavailable: "Algún producto ya no está disponible. Recarga la página.",
  portal_too_many_orders: "Has enviado muchos pedidos hoy. Llámanos para el resto.",
  portal_below_minimum: "El pedido no llega al importe mínimo.",
  portal_wrong_password: "La contraseña actual no es correcta.",
  portal_username_taken: "Ese usuario ya está cogido. Prueba con otro.",
  invalid_request: "Revisa los datos (usuario de 3 a 40 caracteres sin espacios, contraseña de al menos 8).",
};
const errorText = (error: unknown): string =>
  error instanceof PortalApiError ? (ERROR_TEXT[error.code] ?? "No se pudo completar. Inténtalo de nuevo.") : "Sin conexión. Inténtalo de nuevo.";

function LoginForm({ onLogged }: { onLogged: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => portalApi.login(username.trim(), password),
    onSuccess: (result) => { portalSession.set(result.token); onLogged(); },
  });
  const submit = (event: FormEvent) => { event.preventDefault(); login.mutate(); };
  return (
    <main className="portal portal--login">
      <form className="portal-card" onSubmit={submit}>
        <h1>Haz tu pedido</h1>
        <p className="portal-muted">Entra con el usuario y la contraseña que te hemos dado.</p>
        <label>Usuario
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" required />
        </label>
        <label>Contraseña
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {login.isError && <p role="alert" className="portal-error">{errorText(login.error)}</p>}
        <button className="portal-primary" type="submit" disabled={login.isPending}>{login.isPending ? "Entrando…" : "Entrar"}</button>
      </form>
    </main>
  );
}

const kgText = (value: number): string => String(Math.round(value * 1000) / 1000).replace(".", ",");
const EARLIEST = "05:00";
const LATEST = "23:00";
const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function ProductPhoto({ product }: { product: PortalProduct }) {
  const image = useQuery({
    queryKey: ["portal", "image", product.productId, product.imageVersion],
    queryFn: async () => URL.createObjectURL(await portalApi.productImage(product.productId)),
    enabled: product.imageVersion !== null,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
  const [zoom, setZoom] = useState(false);
  if (!image.data) return null;
  return (
    <>
      <button type="button" className="portal-photo-btn" onClick={() => setZoom(true)} aria-label={`Ver foto de ${product.name} más grande`}>
        <img className="portal-photo" src={image.data} alt="" loading="lazy" width={64} height={64} />
      </button>
      {zoom && (
        <div className="portal-zoom" role="dialog" aria-label={product.name} onClick={() => setZoom(false)}>
          <img src={image.data} alt={product.name} />
          <strong>{product.name}</strong>
          <span>Toca para cerrar</span>
        </div>
      )}
    </>
  );
}

function OrderForm({ me, products, quantities, setQuantities, onSent, onRepeat }: {
  me: PortalMe;
  products: PortalProduct[];
  quantities: Record<string, number>;
  setQuantities: (next: Record<string, number>) => void;
  onSent: () => void;
  onRepeat: (order: PortalOrder) => void;
}) {
  const [pickedDate, setPickedDate] = useState(me.minDate);
  const [from, setFrom] = useState("08:00");
  const [to, setTo] = useState("14:00");
  const [wantsInvoice, setWantsInvoice] = useState(true);
  const [notes, setNotes] = useState("");
  const [weekly, setWeekly] = useState(false);
  const result = useMemo(() => estimate(products, quantities), [products, quantities]);
  const minDate = me.minDateByLead[String(result.lead)] ?? me.minDate;
  const date = pickedDate < minDate ? minDate : pickedDate;
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: async () => {
      const lines = result.lines.map((line) => ({ productId: line.product.productId, quantity: String(line.quantity) }));
      const order = await portalApi.createOrder({ deliveryDate: date, deliveryFrom: from, deliveryTo: to, wantsInvoice, notes: notes.trim() || null, lines });
      // «Repetir cada semana»: el pedido ya está enviado; si la plantilla falla, no se pierde nada.
      if (weekly) await portalApi.createStanding({ weekday: isoWeekday(date), deliveryFrom: from, deliveryTo: to, wantsInvoice, notes: notes.trim() || null, lines }).catch(() => undefined);
      return order;
    },
    onSuccess: async () => {
      setQuantities({});
      setNotes("");
      setWeekly(false);
      await queryClient.invalidateQueries({ queryKey: ["portal", "standing"] });
      await queryClient.invalidateQueries({ queryKey: ["portal", "orders"] });
      onSent();
    },
  });
  const step = (product: PortalProduct, delta: number) => {
    const next = Math.max(0, Math.round(((quantities[product.productId] ?? 0) + delta) * 100) / 100);
    setQuantities({ ...quantities, [product.productId]: next });
  };
  const history = useQuery({ queryKey: ["portal", "orders"], queryFn: () => portalApi.orders() });
  const usual = history.data?.items.find((order) => order.state !== "rejected" && order.state !== "cancelled" && order.lines.some((line) => products.some((p) => p.productId === line.productId && !p.unavailable)));
  const minOrder = Number(me.minOrder);
  const belowMin = minOrder > 0 && !result.hasOnRequest && result.subtotal < minOrder;
  const timeOk = from >= EARLIEST && to <= LATEST && minutesOf(to) - minutesOf(from) >= 15;
  const ready = result.lines.length > 0 && !belowMin && timeOk && date >= minDate && date <= me.maxDate;

  return (
    <>
      <p className={me.afterCutoff ? "portal-note portal-note--warn" : "portal-note"}>
        {me.afterCutoff
          ? `Ya ha pasado tu hora límite (${me.cutoffTime}). El primer día disponible es el ${formatDate(me.minDate)}.`
          : `Puedes pedir para mañana hasta las ${me.cutoffTime}. Pasada esa hora, para pasado mañana.`}
      </p>
      {minOrder > 0 && <p className="portal-note">Pedido mínimo: {euro(minOrder)} (sin IVA).</p>}
      {usual && result.lines.length === 0 && (
        <button type="button" className="portal-usual" onClick={() => onRepeat(usual)}>
          ↻ Lo de siempre · tu último pedido ({formatDate(usual.deliveryDate)})
        </button>
      )}
      <section aria-label="Productos" className="portal-products">
        {products.length === 0 && <p className="portal-muted">Todavía no tienes productos activos. Avísanos y los preparamos.</p>}
        {products.map((product) => {
          const quantity = quantities[product.productId] ?? 0;
          const perUnit = product.orderUnit === "kg" ? 5 : 1;
          return (
            <article key={product.productId} className={`portal-product${quantity > 0 && !product.unavailable ? " portal-product--on" : ""}${product.unavailable ? " portal-product--off" : ""}`}>
              <ProductPhoto product={product} />
              <div className="portal-product__info">
                <strong>{product.name}</strong>
                {product.priceOnRequest ? (
                  <span className="portal-price portal-price--ask">Solicitar precio</span>
                ) : product.pricePerKg ? (
                  <span className="portal-price">{euro(product.pricePerKg)}/kg <small>+ {Number(product.taxRate)} % IVA</small></span>
                ) : (
                  <span className="portal-price">{euro(product.price ?? 0)}/{product.unitLabel} <small>+ {Number(product.taxRate)} % IVA</small></span>
                )}
                <span>
                  {product.orderUnit === "bolsa" ? `Se pide por ${product.unitLabel}` : product.orderUnit === "kg" ? "Se pide en kg" : `Se pide por ${product.unitLabel}`}
                  {quantity > 0 && product.orderUnit === "bolsa" && product.kgPerUnit ? ` · ${kgText(quantity * product.kgPerUnit)} kg` : ""}
                </span>
                {product.leadDays > 1 && <span className="portal-lead">Pídelo con 48 h de antelación</span>}
              </div>
              {product.unavailable ? <span className="portal-badge portal-badge--off">Agotado hoy</span> : <div className="portal-stepper" role="group" aria-label={`Cantidad de ${product.name}`}>
                <button type="button" onClick={() => step(product, -perUnit)} disabled={quantity <= 0} aria-label="Quitar">−</button>
                <input
                  inputMode="decimal"
                  value={quantity > 0 ? String(quantity).replace(".", ",") : ""}
                  placeholder="0"
                  onChange={(e) => {
                    const value = Number(e.target.value.replace(",", "."));
                    setQuantities({ ...quantities, [product.productId]: Number.isFinite(value) && value >= 0 ? value : 0 });
                  }}
                  aria-label={`Cantidad de ${product.name}`}
                />
                <button type="button" onClick={() => step(product, perUnit)} aria-label="Añadir">+</button>
              </div>}
            </article>
          );
        })}
      </section>

      {result.lines.length > 0 && (
        <section className="portal-card" aria-label="Tu pedido">
          <h2>Tu pedido</h2>
          <ul className="portal-lines">
            {result.lines.map((line) => (
              <li key={line.product.productId}>
                <span>
                  {quantityText(line.quantity, line.product.orderUnit, line.product.kgPerUnit)} · {line.product.name}
                  {line.product.pricePerKg && <small> ({euro(line.product.pricePerKg)}/kg)</small>}
                </span>
                {line.onRequest ? <em className="portal-ask">a consultar</em> : <strong>{euro(line.subtotal)}</strong>}
              </li>
            ))}
          </ul>
          <dl className="portal-totals">
            <div><dt>Base</dt><dd>{euro(result.subtotal)}</dd></div>
            <div><dt>IVA</dt><dd>{euro(result.tax)}</dd></div>
            <div className="portal-totals__total"><dt>Total</dt><dd>{euro(result.total)}</dd></div>
          </dl>
          {result.hasOnRequest && <p className="portal-muted">Los productos «a consultar» no suman en el total: te diremos su precio al confirmar el pedido.</p>}

          <label>Día de entrega
            <input type="date" value={date} min={minDate} max={me.maxDate} onChange={(e) => setPickedDate(e.target.value)} />
          </label>
          {result.lead > 1 && <p className="portal-note portal-note--warn">Ajo o cebolla pelados: necesitamos 48 h de antelación. Primer día disponible: {formatDate(minDate)}.</p>}
          <fieldset>
            <legend>¿A qué horas podemos entregarte?</legend>
            <div className="portal-times">
              <label>Desde
                <input type="time" step={900} min={EARLIEST} max={LATEST} value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>Hasta
                <input type="time" step={900} min={EARLIEST} max={LATEST} value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            <p className="portal-muted">Pon el margen que te vale (por ejemplo de 09:30 a 10:00). Es orientativo para nosotros, no una obligación: intentamos ajustarnos pero el reparto puede variar.</p>
            {!timeOk && <p className="portal-error">Pon un horario entre las 05:00 y las 23:00, con al menos 15 minutos de margen.</p>}
          </fieldset>
          <fieldset>
            <legend>Documento</legend>
            <div className="portal-segment">
              <button type="button" className={wantsInvoice ? "is-on" : ""} aria-pressed={wantsInvoice} onClick={() => setWantsInvoice(true)}>Con factura</button>
              <button type="button" className={!wantsInvoice ? "is-on" : ""} aria-pressed={!wantsInvoice} onClick={() => setWantsInvoice(false)}>Solo albarán</button>
            </div>
            <p className="portal-muted">El precio es el mismo en ambos casos.</p>
          </fieldset>
          <label className="portal-check">
            <input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} />
            <span>Repetir este pedido todos {everyWeekday(isoWeekday(date))} <small>(lo creamos solos cada semana y te lo confirmamos; lo puedes pausar cuando quieras)</small></span>
          </label>
          <label>Comentario (opcional)
            <textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Por ejemplo: entregar por la puerta de atrás" />
          </label>
          {belowMin && <p className="portal-error">Te faltan {euro(minOrder - result.subtotal)} (sin IVA) para llegar al pedido mínimo de {euro(minOrder)}.</p>}
          {send.isError && <p role="alert" className="portal-error">{errorText(send.error)}</p>}
          <button className="portal-primary" type="button" disabled={!ready || send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? "Enviando…" : result.total > 0 ? `Enviar pedido · ${euro(result.total)}` : "Enviar pedido"}
          </button>
        </section>
      )}
    </>
  );
}

function StandingOrders() {
  const queryClient = useQueryClient();
  const standing = useQuery({ queryKey: ["portal", "standing"], queryFn: () => portalApi.standing() });
  const refresh = (data: { items: unknown }) => queryClient.setQueryData(["portal", "standing"], data);
  const toggle = useMutation({ mutationFn: (item: { id: string; isActive: boolean }) => portalApi.setStandingActive(item.id, item.isActive), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => portalApi.removeStanding(id), onSuccess: refresh });
  const items = standing.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="portal-card" aria-label="Pedidos fijos">
      <h2>Pedidos fijos semanales</h2>
      <p className="portal-muted">Cada semana creamos este pedido por ti y te lo confirmamos. Si algún día no lo necesitas, páusalo.</p>
      {items.map((item) => (
        <article key={item.id} className={`portal-standing${item.isActive ? "" : " portal-standing--off"}`}>
          <strong>Todos {everyWeekday(item.weekday)} · {item.deliveryFrom} – {item.deliveryTo}</strong>
          <span className="portal-muted">{item.lines.map((line) => `${String(Number(line.quantity)).replace(".", ",")} × ${line.name}`).join(", ")}</span>
          <span className="portal-muted">{item.isActive ? `Próximo: ${formatDate(item.nextDate)}` : "En pausa"} · {item.wantsInvoice ? "Con factura" : "Solo albarán"}</span>
          <div className="portal-actions">
            <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: item.id, isActive: !item.isActive })}>{item.isActive ? "Pausar" : "Reanudar"}</button>
            <button type="button" disabled={remove.isPending} onClick={() => { if (window.confirm("¿Quitar este pedido fijo?")) remove.mutate(item.id); }}>Quitar</button>
          </div>
        </article>
      ))}
    </section>
  );
}

function History({ products, onRepeat }: { products: PortalProduct[]; onRepeat: (order: PortalOrder) => void }) {
  const queryClient = useQueryClient();
  const orders = useQuery({ queryKey: ["portal", "orders"], queryFn: () => portalApi.orders(), refetchInterval: 30_000 });
  const cancel = useMutation({
    mutationFn: (id: string) => portalApi.cancelOrder(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["portal", "orders"] }),
  });
  const available = new Set(products.map((product) => product.productId));
  if (orders.isLoading) return <p className="portal-muted">Cargando…</p>;
  const items = orders.data?.items ?? [];
  if (!items.length) return <><StandingOrders /><p className="portal-muted">Todavía no has hecho ningún pedido.</p></>;
  const spent = items.filter((order) => order.state !== "rejected" && order.state !== "cancelled").reduce((sum, order) => sum + Number(order.total), 0);
  return (
    <>
      <StandingOrders />
      <p className="portal-note">{items.length} pedidos · {euro(spent)} en total (IVA incl., sin contar productos a consultar)</p>
      {items.map((order) => (
        <article key={order.id} className={`portal-card portal-order portal-order--${order.state}`}>
          <header>
            <strong>Para el {formatDate(order.deliveryDate)}</strong>
            <span className="portal-badge">{STATE_LABEL[order.state]}</span>
          </header>
          {order.timeText && <p className="portal-muted">Horario orientativo: {order.timeText} h</p>}
          <ul className="portal-lines">
            {order.lines.map((line, index) => (
              <li key={index}>
                <span>{quantityText(Number(line.quantity), line.unit, line.kgPerUnit ? Number(line.kgPerUnit) : null)} · {line.description}</span>
                {line.priceOnRequest ? <em className="portal-ask">a consultar</em> : <strong>{euro(line.lineSubtotal)}</strong>}
              </li>
            ))}
          </ul>
          <p className="portal-muted">{order.wantsInvoice ? "Con factura" : "Solo albarán"} · Total {euro(order.total)} (IVA incl.)</p>
          {order.rejectReason && <p className="portal-error">Motivo: {order.rejectReason}</p>}
          <div className="portal-actions">
            {order.state === "received" && (
              <button type="button" onClick={() => { if (window.confirm("¿Cancelar este pedido?")) cancel.mutate(order.id); }}>Cancelar</button>
            )}
            {order.lines.some((line) => available.has(line.productId)) && <button type="button" onClick={() => onRepeat(order)}>Repetir este pedido</button>}
          </div>
        </article>
      ))}
    </>
  );
}

const NOTE_STATE: Record<string, string> = { uninvoiced: "sin facturar", invoiced: "facturado", paid: "pagado" };
const monthLabel = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString("es-ES", { month: "long", year: "numeric" });

function IncidentForm({ noteId, label, onDone }: { noteId: string; label: string; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<IncidentKind>("missing");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState(false);
  const send = useMutation({
    mutationFn: () => portalApi.createIncident({ deliveryNoteId: noteId, kind, note: note.trim(), ...(photo ? { photo: { contentType: "image/jpeg", data: photo } } : {}) }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["portal", "incidents"] }); onDone(); },
  });
  return (
    <form className="portal-incident-form" onSubmit={(event) => { event.preventDefault(); send.mutate(); }}>
      <strong>Avisar de un problema en {label}</strong>
      <label>¿Qué ha pasado?
        <select value={kind} onChange={(e) => setKind(e.target.value as IncidentKind)}>
          {(Object.keys(INCIDENT_KIND_TEXT) as IncidentKind[]).map((key) => <option key={key} value={key}>{INCIDENT_KIND_TEXT[key]}</option>)}
        </select>
      </label>
      <label>Cuéntanos qué pasa
        <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: faltan 2 bolsas de 2,5 kg" />
      </label>
      <label>Foto (opcional)
        <input type="file" accept="image/*" onChange={async (event) => {
          const file = event.target.files?.[0];
          setPhotoError(false);
          if (!file) { setPhoto(null); return; }
          try { setPhoto(await resizeToJpegBase64(file, 900, 0.7)); } catch { setPhoto(null); setPhotoError(true); }
        }} />
      </label>
      {photoError && <p role="alert" className="portal-error">No se pudo usar esa foto. Prueba con otra.</p>}
      {send.isError && <p role="alert" className="portal-error">No se pudo enviar el aviso. Inténtalo de nuevo.</p>}
      <div className="portal-incident-actions">
        <button type="submit" disabled={send.isPending || !note.trim()}>{send.isPending ? "Enviando…" : "Enviar aviso"}</button>
        <button type="button" className="portal-link" onClick={onDone}>Cancelar</button>
      </div>
    </form>
  );
}

function Incidents() {
  const incidents = useQuery({ queryKey: ["portal", "incidents"], queryFn: () => portalApi.incidents() });
  const items = incidents.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="portal-card" aria-label="Mis avisos">
      <h2>Mis avisos</h2>
      <ul className="portal-docs">
        {items.map((item) => (
          <li key={item.id}>
            <span>
              <strong>{item.deliveryNoteLabel}</strong> · {INCIDENT_KIND_TEXT[item.kind]} · {item.status === "open" ? "pendiente de respuesta" : "resuelto"}
              <small>{item.note}</small>
              {item.response && <small>Respuesta: {item.response}</small>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Copia al portapapeles y avisa un momento con «¡Copiado!». */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="portal-link" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { window.prompt("Copia este texto:", text); }
    }}>{done ? "¡Copiado!" : label}</button>
  );
}

function PayCard({ invoices, pending }: { invoices: PortalDocuments["invoices"]; pending: string }) {
  const info = useQuery({ queryKey: ["portal", "paymentInfo"], queryFn: () => portalApi.paymentInfo(), retry: false });
  const data = info.data?.info;
  const open = invoices.filter((inv) => !inv.paid);
  if (!data || open.length === 0) return null;
  const numbers = open.map((inv) => inv.label);
  const concept = numbers.length === 1 ? `Factura ${numbers[0]}` : `Facturas ${numbers.join(", ")}`;
  const amount = Number(pending).toFixed(2).replace(".", ",");
  return (
    <section className="portal-card portal-pay" aria-label="Cómo pagar">
      <h2>Cómo pagar</h2>
      <dl>
        <dt>Titular</dt><dd>{data.holder}</dd>
        <dt>IBAN</dt><dd><strong>{data.ibanFormatted}</strong> <CopyButton text={data.iban} label="Copiar" /></dd>
        {data.bank && <><dt>Banco</dt><dd>{data.bank}</dd></>}
        <dt>Importe</dt><dd><strong>{euro(pending)}</strong> <CopyButton text={amount} label="Copiar" /></dd>
        <dt>Concepto</dt><dd><strong>{concept}</strong> <CopyButton text={concept} label="Copiar" /></dd>
        {data.bizumPhone && <><dt>Bizum</dt><dd>{data.bizumPhone} <CopyButton text={data.bizumPhone.replace(/\s/g, "")} label="Copiar" /></dd></>}
      </dl>
      {data.instructions && <p className="portal-muted">{data.instructions}</p>}
      <small className="portal-muted">Pon el concepto tal cual para que podamos marcar tu pago enseguida.</small>
    </section>
  );
}

function Documents() {
  const docs = useQuery({ queryKey: ["portal", "documents"], queryFn: () => portalApi.documents() });
  const [error, setError] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [month, setMonth] = useState("");
  const open = (kind: "delivery-notes" | "invoices", id: string) => { setError(false); portalApi.openPdf(kind, id).catch(() => setError(true)); };
  if (docs.isLoading) return <p className="portal-muted">Cargando…</p>;
  if (docs.isError) return <p role="alert" className="portal-error">No se pudieron cargar tus documentos.</p>;
  const { balance, months, deliveryNotes, invoices } = docs.data!;
  if (!deliveryNotes.length && !invoices.length) return <p className="portal-muted">Todavía no tienes albaranes ni facturas emitidos.</p>;
  const selected = month || months[0] || "";
  const hasDebt = balance.pendingCount > 0 || Number(balance.uninvoicedNotes) > 0;
  return (
    <>
      {error && <p role="alert" className="portal-error">No se pudo abrir el documento. Inténtalo de nuevo.</p>}
      {hasDebt && (
        <section className={`portal-card portal-balance${balance.overdueCount ? " portal-balance--overdue" : ""}`} aria-label="Saldo pendiente">
          <h2>Pendiente de pago</h2>
          <p className="portal-balance-total">{euro(balance.pending)}</p>
          <small>{balance.pendingCount} {balance.pendingCount === 1 ? "factura pendiente" : "facturas pendientes"}</small>
          {balance.overdueCount > 0 && <p className="portal-error">Vencido: {euro(balance.overdue)} ({balance.overdueCount})</p>}
          {Number(balance.uninvoicedNotes) > 0 && <small>Albaranes todavía sin facturar: {euro(balance.uninvoicedNotes)}</small>}
        </section>
      )}
      <PayCard invoices={invoices} pending={balance.pending} />
      {months.length > 0 && (
        <section className="portal-card" aria-label="Extracto mensual">
          <h2>Extracto mensual</h2>
          <div className="portal-incident-actions">
            <select value={selected} onChange={(e) => setMonth(e.target.value)} aria-label="Mes">
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <button type="button" onClick={() => { setError(false); portalApi.openStatement(selected).catch(() => setError(true)); }}>Ver PDF</button>
          </div>
        </section>
      )}
      {invoices.length > 0 && (
        <section className="portal-card" aria-label="Facturas">
          <h2>Facturas</h2>
          <ul className="portal-docs">
            {invoices.map((doc) => (
              <li key={doc.id}>
                <span><strong>{doc.label}</strong> · {formatDate(doc.date)}<small>{euro(doc.total)} · {doc.paid ? "pagada" : doc.overdue ? `VENCIDA (pendiente ${euro(doc.pending)})` : `pendiente de pago (${euro(doc.pending)})`}</small></span>
                <button type="button" onClick={() => open("invoices", doc.id)}>Ver PDF</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {deliveryNotes.length > 0 && (
        <section className="portal-card" aria-label="Albaranes">
          <h2>Albaranes</h2>
          <ul className="portal-docs">
            {deliveryNotes.map((doc) => (
              <li key={doc.id} className="portal-doc-row">
                <span><strong>{doc.label}</strong> · {formatDate(doc.date)}<small>{euro(doc.total)} · {NOTE_STATE[doc.state]}</small></span>
                <span className="portal-doc-buttons">
                  <button type="button" onClick={() => open("delivery-notes", doc.id)}>Ver PDF</button>
                  <button type="button" className="portal-link" onClick={() => setReporting(reporting === doc.id ? null : doc.id)}>Avisar de incidencia</button>
                </span>
                {reporting === doc.id && <IncidentForm noteId={doc.id} label={doc.label} onDone={() => setReporting(null)} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Incidents />
    </>
  );
}

function AccountForm({ me, onDone }: { me: PortalMe; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [username, setUsername] = useState(me.username);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [saved, setSaved] = useState(false);
  const change = useMutation({
    mutationFn: () => portalApi.changeCredentials({
      currentPassword: current,
      ...(username.trim().toLowerCase() !== me.username ? { newUsername: username.trim() } : {}),
      ...(password ? { newPassword: password } : {}),
    }),
    onSuccess: async () => {
      setCurrent(""); setPassword(""); setAgain(""); setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ["portal", "me"] });
      onDone();
    },
  });
  const nothing = username.trim().toLowerCase() === me.username && !password;
  const mismatch = password !== again;
  const tooShort = password.length > 0 && password.length < 8;
  return (
    <form className="portal-card" onSubmit={(event) => { event.preventDefault(); setSaved(false); change.mutate(); }}>
      <h2>Mi cuenta</h2>
      <p className="portal-muted">Puedes cambiar tu usuario y tu contraseña cuando quieras. Para hacerlo te pedimos la contraseña actual.</p>
      <label>Usuario
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" />
      </label>
      <p className="portal-muted">Letras, números, punto, guion o guion bajo (de 3 a 40).</p>
      <label>Contraseña nueva (deja en blanco para no cambiarla)
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </label>
      {tooShort && <p className="portal-error">Mínimo 8 caracteres.</p>}
      {password && (
        <label>Repite la contraseña nueva
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </label>
      )}
      {password && again && mismatch && <p className="portal-error">Las contraseñas no coinciden.</p>}
      <label>Contraseña actual
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
      </label>
      {change.isError && <p role="alert" className="portal-error">{errorText(change.error)}</p>}
      {saved && <p role="status" className="portal-ok">Guardado. A partir de ahora entra con tus datos nuevos.</p>}
      <button className="portal-primary" type="submit" disabled={change.isPending || nothing || mismatch || tooShort || !current}>
        {change.isPending ? "Guardando…" : "Guardar cambios"}
      </button>
    </form>
  );
}

const PROMPT_KEY = "factupapa_portal_account_prompt";
const promptSeen = (username: string): boolean => { try { return localStorage.getItem(`${PROMPT_KEY}:${username}`) === "1"; } catch { return false; } };
const markPromptSeen = (username: string): void => { try { localStorage.setItem(`${PROMPT_KEY}:${username}`, "1"); } catch { /* nada */ } };

export function PortalPage() {
  const queryClient = useQueryClient();
  const [loggedIn, setLoggedIn] = useState(() => Boolean(portalSession.get()));
  const [tab, setTab] = useState<"order" | "history" | "documents" | "account">("order");
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [sent, setSent] = useState(false);
  const me = useQuery({ queryKey: ["portal", "me"], queryFn: () => portalApi.me(), enabled: loggedIn, retry: false });
  const catalog = useQuery({ queryKey: ["portal", "catalog"], queryFn: () => portalApi.catalog(), enabled: loggedIn && me.isSuccess });

  useEffect(() => {
    if (me.error instanceof PortalApiError && me.error.status === 401) { portalSession.clear(); setLoggedIn(false); }
  }, [me.error]);

  if (!loggedIn) return <LoginForm onLogged={() => { setLoggedIn(true); void queryClient.invalidateQueries({ queryKey: ["portal"] }); }} />;
  const logout = async () => { await portalApi.logout().catch(() => undefined); portalSession.clear(); setLoggedIn(false); queryClient.removeQueries({ queryKey: ["portal"] }); };
  const products = catalog.data?.items ?? [];

  const repeat = (order: PortalOrder) => {
    const next: Record<string, number> = {};
    for (const line of order.lines) if (products.some((product) => product.productId === line.productId && !product.unavailable)) next[line.productId] = Number(line.quantity);
    setQuantities(next);
    setTab("order");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <main className="portal">
      <header className="portal-head">
        <div><strong>{me.data?.name ?? "Pedidos"}</strong><span className="portal-muted"> · pedidos online</span></div>
        <button type="button" onClick={logout}>Salir</button>
      </header>
      <nav className="portal-tabs" aria-label="Secciones">
        <button type="button" className={tab === "order" ? "is-on" : ""} onClick={() => { setTab("order"); setSent(false); }}>Pedir</button>
        <button type="button" className={tab === "history" ? "is-on" : ""} onClick={() => setTab("history")}>Pedidos</button>
        <button type="button" className={tab === "documents" ? "is-on" : ""} onClick={() => setTab("documents")}>Documentos</button>
        <button type="button" className={tab === "account" ? "is-on" : ""} onClick={() => setTab("account")}>Mi cuenta</button>
      </nav>
      {me.data && !me.data.credentialsChanged && !promptDismissed && !promptSeen(me.data.username) && tab !== "account" && (
        <section className="portal-card portal-welcome" role="status">
          <h2>Bienvenido 👋</h2>
          <p>Tu usuario es <strong>{me.data.username}</strong>. Si quieres, puedes cambiar ahora tu usuario y tu contraseña por otros que recuerdes mejor.</p>
          <button className="portal-primary" type="button" onClick={() => { markPromptSeen(me.data!.username); setPromptDismissed(true); setTab("account"); }}>Cambiar usuario y contraseña</button>
          <button type="button" onClick={() => { markPromptSeen(me.data!.username); setPromptDismissed(true); }}>Ahora no</button>
        </section>
      )}
      {(me.isLoading || catalog.isLoading) && <p className="portal-muted">Cargando…</p>}
      {(me.isError || catalog.isError) && !(me.error instanceof PortalApiError && me.error.status === 401) && <p role="alert" className="portal-error">No se pudo cargar. Recarga la página.</p>}
      {me.data && tab === "order" && sent && (
        <section className="portal-card portal-done" role="status">
          <h2>¡Pedido enviado!</h2>
          <p>Lo hemos recibido y te lo confirmaremos. Puedes ver cómo va en «Mis pedidos».</p>
          <button className="portal-primary" type="button" onClick={() => setSent(false)}>Hacer otro pedido</button>
          <button type="button" onClick={() => { setSent(false); setTab("history"); }}>Ver mis pedidos</button>
        </section>
      )}
      {me.data && catalog.data && tab === "order" && !sent && (
        <OrderForm me={me.data} products={products} quantities={quantities} setQuantities={setQuantities} onRepeat={repeat} onSent={() => { setSent(true); window.scrollTo({ top: 0 }); }} />
      )}
      {me.data && tab === "history" && <History products={products} onRepeat={repeat} />}
      {me.data && tab === "documents" && <Documents />}
      {me.data && tab === "account" && <AccountForm me={me.data} onDone={() => markPromptSeen(me.data!.username)} />}
    </main>
  );
}
