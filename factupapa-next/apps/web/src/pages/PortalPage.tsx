import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PortalApiError, STATE_LABEL, estimate, euro, formatDate, portalApi, portalSession,
  type PortalMe, type PortalOrder, type PortalProduct,
} from "../portal/portalApi";

const ERROR_TEXT: Record<string, string> = {
  portal_invalid_credentials: "Usuario o contraseña incorrectos.",
  portal_account_locked: "Demasiados intentos. Espera 15 minutos o pide una contraseña nueva.",
  portal_too_many_attempts: "Demasiados intentos. Espera unos minutos.",
  portal_date_not_allowed: "Esa fecha ya no está disponible. Elige otra.",
  portal_product_unavailable: "Algún producto ya no está disponible. Recarga la página.",
  portal_too_many_orders: "Has enviado muchos pedidos hoy. Llámanos para el resto.",
  invalid_request: "Revisa los datos del pedido.",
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

function OrderForm({ me, products, quantities, setQuantities, onSent }: {
  me: PortalMe;
  products: PortalProduct[];
  quantities: Record<string, number>;
  setQuantities: (next: Record<string, number>) => void;
  onSent: () => void;
}) {
  const [date, setDate] = useState(me.minDate);
  const [slots, setSlots] = useState<string[]>([]);
  const [wantsInvoice, setWantsInvoice] = useState(true);
  const [notes, setNotes] = useState("");
  const result = useMemo(() => estimate(products, quantities), [products, quantities]);
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: () => portalApi.createOrder({
      deliveryDate: date,
      slots,
      wantsInvoice,
      notes: notes.trim() || null,
      lines: result.lines.map((line) => ({ productId: line.product.productId, quantity: String(line.quantity) })),
    }),
    onSuccess: async () => {
      setQuantities({});
      setNotes("");
      setSlots([]);
      await queryClient.invalidateQueries({ queryKey: ["portal", "orders"] });
      onSent();
    },
  });
  const step = (product: PortalProduct, delta: number) => {
    const next = Math.max(0, Math.round(((quantities[product.productId] ?? 0) + delta) * 100) / 100);
    setQuantities({ ...quantities, [product.productId]: next });
  };
  const toggleSlot = (value: string) => setSlots(slots.includes(value) ? slots.filter((slot) => slot !== value) : [...slots, value]);
  const ready = result.lines.length > 0 && slots.length > 0 && date >= me.minDate && date <= me.maxDate;

  return (
    <>
      <p className={me.afterCutoff ? "portal-note portal-note--warn" : "portal-note"}>
        {me.afterCutoff
          ? `Ya ha pasado tu hora límite (${me.cutoffTime}). El primer día disponible es el ${formatDate(me.minDate)}.`
          : `Puedes pedir para mañana hasta las ${me.cutoffTime}. Pasada esa hora, para pasado mañana.`}
      </p>
      <section aria-label="Productos" className="portal-products">
        {products.length === 0 && <p className="portal-muted">Todavía no tienes productos activos. Avísanos y los preparamos.</p>}
        {products.map((product) => {
          const quantity = quantities[product.productId] ?? 0;
          return (
            <article key={product.productId} className={`portal-product${quantity > 0 ? " portal-product--on" : ""}`}>
              <div className="portal-product__info">
                <strong>{product.name}</strong>
                <span>{product.unitLabel}</span>
                <span className="portal-price">{euro(product.price)} <small>+ {Number(product.taxRate)} % IVA</small></span>
              </div>
              <div className="portal-stepper" role="group" aria-label={`Cantidad de ${product.name}`}>
                <button type="button" onClick={() => step(product, product.orderUnit === "kg" ? -5 : -1)} disabled={quantity <= 0} aria-label="Quitar">−</button>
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
                <button type="button" onClick={() => step(product, product.orderUnit === "kg" ? 5 : 1)} aria-label="Añadir">+</button>
              </div>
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
                <span>{String(line.quantity).replace(".", ",")} × {line.product.name} <small>({euro(line.product.price)})</small></span>
                <strong>{euro(line.subtotal)}</strong>
              </li>
            ))}
          </ul>
          <dl className="portal-totals">
            <div><dt>Base</dt><dd>{euro(result.subtotal)}</dd></div>
            <div><dt>IVA</dt><dd>{euro(result.tax)}</dd></div>
            <div className="portal-totals__total"><dt>Total</dt><dd>{euro(result.total)}</dd></div>
          </dl>

          <label>Día de entrega
            <input type="date" value={date} min={me.minDate} max={me.maxDate} onChange={(e) => setDate(e.target.value)} />
          </label>
          <fieldset>
            <legend>Franjas de reparto que prefieres</legend>
            <div className="portal-chips">
              {me.slots.map((slot) => (
                <button type="button" key={slot.value} aria-pressed={slots.includes(slot.value)} className={slots.includes(slot.value) ? "is-on" : ""} onClick={() => toggleSlot(slot.value)}>
                  {slot.label}
                </button>
              ))}
            </div>
            <p className="portal-muted">Es una indicación orientativa para nosotros, no una obligación: intentamos ajustarnos pero el reparto puede variar.</p>
          </fieldset>
          <fieldset>
            <legend>Documento</legend>
            <div className="portal-segment">
              <button type="button" className={wantsInvoice ? "is-on" : ""} aria-pressed={wantsInvoice} onClick={() => setWantsInvoice(true)}>Con factura</button>
              <button type="button" className={!wantsInvoice ? "is-on" : ""} aria-pressed={!wantsInvoice} onClick={() => setWantsInvoice(false)}>Solo albarán</button>
            </div>
            <p className="portal-muted">El precio es el mismo en ambos casos.</p>
          </fieldset>
          <label>Comentario (opcional)
            <textarea rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Por ejemplo: entregar por la puerta de atrás" />
          </label>
          {send.isError && <p role="alert" className="portal-error">{errorText(send.error)}</p>}
          <button className="portal-primary" type="button" disabled={!ready || send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? "Enviando…" : `Enviar pedido · ${euro(result.total)}`}
          </button>
          {slots.length === 0 && <p className="portal-muted">Elige al menos una franja de reparto.</p>}
        </section>
      )}
    </>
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
  if (!items.length) return <p className="portal-muted">Todavía no has hecho ningún pedido.</p>;
  const spent = items.filter((order) => order.state !== "rejected" && order.state !== "cancelled").reduce((sum, order) => sum + Number(order.total), 0);
  return (
    <>
      <p className="portal-note">{items.length} pedidos · {euro(spent)} en total (IVA incl.)</p>
      {items.map((order) => (
        <article key={order.id} className={`portal-card portal-order portal-order--${order.state}`}>
          <header>
            <strong>Para el {formatDate(order.deliveryDate)}</strong>
            <span className="portal-badge">{STATE_LABEL[order.state]}</span>
          </header>
          <ul className="portal-lines">
            {order.lines.map((line, index) => (
              <li key={index}><span>{Number(line.quantity)} × {line.description}</span><strong>{euro(line.lineSubtotal)}</strong></li>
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

export function PortalPage() {
  const queryClient = useQueryClient();
  const [loggedIn, setLoggedIn] = useState(() => Boolean(portalSession.get()));
  const [tab, setTab] = useState<"order" | "history">("order");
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
    for (const line of order.lines) if (products.some((product) => product.productId === line.productId)) next[line.productId] = Number(line.quantity);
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
        <button type="button" className={tab === "order" ? "is-on" : ""} onClick={() => { setTab("order"); setSent(false); }}>Hacer pedido</button>
        <button type="button" className={tab === "history" ? "is-on" : ""} onClick={() => setTab("history")}>Mis pedidos</button>
      </nav>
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
        <OrderForm me={me.data} products={products} quantities={quantities} setQuantities={setQuantities} onSent={() => { setSent(true); window.scrollTo({ top: 0 }); }} />
      )}
      {me.data && tab === "history" && <History products={products} onRepeat={repeat} />}
    </main>
  );
}
