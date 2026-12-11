import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, PackageCheck, Pencil, RotateCcw, Store, Truck, X } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api/client";
import { DELIVERERS, ordersApi, type Deliverer, type Order, type OrderLine } from "../api/workspace";
import { todayLocal } from "../utils/format";
import { doneOfText, formatShortDate, isOverdue, progressPercent, remainingText, unitName } from "./helpers";
import { askConfirm } from "../ui/dialogs";
import { OrderEditor } from "./OrderEditor";

const errorText = (error: unknown): string =>
  error instanceof ApiError && error.code === "invalid_request"
    ? "Esa cantidad no es válida: no puede pasar de lo pedido ni quedar por debajo de cero."
    : "No se pudo guardar. Inténtalo de nuevo.";

function LineProgress({ order, line, readOnly, compact }: { order: Order; line: OrderLine; readOnly: boolean; compact: boolean }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  // En el Resumen los controles van plegados: se abren al pulsar «Anotar avance».
  const [expanded, setExpanded] = useState(!compact);
  // «Corregir lo hecho»: poner el total exacto (o quitar 1) con un motivo, p. ej. si una bolsa se llevó a otro sitio.
  const [adjusting, setAdjusting] = useState(false);
  const [exact, setExact] = useState(line.quantityDone);
  const [reason, setReason] = useState("");
  const progress = useMutation({
    mutationFn: (body: ({ delta: string } | { done: string }) & { note?: string | null }) => ordersApi.progress(order.id, line.id, body),
    onSuccess: async () => {
      setAmount("");
      setReason("");
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
  });
  const exactTyped = exact.trim().replace(",", ".");
  const exactValid = /^\d{1,9}(\.\d{1,3})?$/.test(exactTyped) && Number(exactTyped) <= Number(line.quantityOrdered);
  const percent = progressPercent(line);
  const complete = Number(line.quantityPending) <= 0;
  const typed = amount.trim().replace(",", ".");
  const valid = /^\d{1,9}(\.\d{1,3})?$/.test(typed) && Number(typed) > 0;

  return (
    <li className={`order-line${complete ? " order-line--done" : ""}`}>
      <div className="order-line__head">
        <strong>{line.description}</strong>
        <span>{doneOfText(line)}</span>
      </div>
      <div
        className="order-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`${line.description}: ${percent} % hecho`}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className={`order-line__left${complete ? " is-done" : ""}`}>{remainingText(line)}</p>
      {!readOnly && compact && !expanded && !complete && (
        <button type="button" className="order-btn" onClick={() => setExpanded(true)}>
          Anotar avance
        </button>
      )}
      {!readOnly && expanded && (
        <div className="order-line__actions">
          {!complete && (
            <>
              <label className="order-line__input">
                <span className="sr-only">Cantidad hecha de {line.description}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder={`Hechas hoy (${unitName(line.unit, "2")})`}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="order-btn order-btn--primary"
                disabled={!valid || progress.isPending}
                onClick={() => progress.mutate({ delta: typed })}
              >
                <Check aria-hidden="true" /> Apuntar
              </button>
              <button
                type="button"
                className="order-btn"
                disabled={progress.isPending}
                onClick={() => progress.mutate({ done: line.quantityOrdered })}
              >
                Todo hecho
              </button>
            </>
          )}
          {Number(line.quantityDone) > 0 && (
            <button
              type="button"
              className="order-btn order-btn--quiet"
              disabled={progress.isPending}
              onClick={() => progress.mutate({ done: "0" })}
              title="Volver a empezar esta línea"
            >
              Quitar avance
            </button>
          )}
        </div>
      )}
      {!readOnly && !compact && (
        <>
          <button
            type="button"
            className="order-btn order-btn--quiet"
            aria-expanded={adjusting}
            onClick={() => {
              setExact(line.quantityDone);
              setAdjusting((value) => !value);
            }}
          >
            <Pencil aria-hidden="true" /> Corregir lo hecho
          </button>
          {adjusting && (
            <div className="order-line__adjust">
              <p className="form-hint">
                Si una bolsa se entregó en otro sitio, a una prueba o se estropeó, baja lo hecho aquí y, si hace falta, súmala en el otro pedido.
              </p>
              <label className="order-line__input">
                <span>Hecho en total ({unitName(line.unit, "2")})</span>
                <input type="text" inputMode="decimal" value={exact} onChange={(event) => setExact(event.target.value)} />
              </label>
              <label className="order-line__input">
                <span>Motivo (opcional)</span>
                <input type="text" maxLength={120} placeholder="Ej.: se la llevó otro bar · muestra · prueba" value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="order-line__actions">
                <button
                  type="button"
                  className="order-btn order-btn--primary"
                  disabled={!exactValid || progress.isPending || exactTyped === line.quantityDone}
                  onClick={() => progress.mutate({ done: exactTyped, note: reason.trim() || null })}
                >
                  Guardar
                </button>
                <button
                  type="button"
                  className="order-btn"
                  disabled={Number(line.quantityDone) < 1 || progress.isPending}
                  onClick={() => progress.mutate({ delta: "-1", note: reason.trim() || null })}
                >
                  Quitar 1
                </button>
                <button
                  type="button"
                  className="order-btn"
                  disabled={Number(line.quantityPending) < 1 || progress.isPending}
                  onClick={() => progress.mutate({ delta: "1", note: reason.trim() || null })}
                >
                  Sumar 1
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {progress.isError && (
        <p className="action-feedback action-feedback--error" role="alert">
          {errorText(progress.error)}
        </p>
      )}
    </li>
  );
}

export function OrderCard({ order, compact = false }: { order: Order; compact?: boolean }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => ordersApi.cancel(order.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
  const assign = useMutation({
    mutationFn: (deliverer: Deliverer | null) => ordersApi.update(order.id, { deliverer }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
  const deliver = useMutation({
    mutationFn: (delivered: boolean) => ordersApi.setDelivered(order.id, delivered),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
  const reopen = useMutation({
    mutationFn: () => ordersApi.reopen(order.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["orders"] }),
  });
  const [editing, setEditing] = useState(false);
  const open = order.status === "open";
  // Un pedido abierto o ya hecho se puede corregir; uno cancelado hay que reabrirlo.
  const editable = order.status !== "cancelled";
  // Hecho (bolsas preparadas) no es entregado: mientras no se entregue sigue en pendientes.
  const toDeliver = order.status === "completed" && !order.deliveredAt;
  const overdue = (open || toDeliver) && isOverdue(order.dueDate, todayLocal());
  const pendingLines = order.lines.filter((line) => Number(line.quantityPending) > 0).length;

  return (
    <article className={`order-card${compact ? " order-card--compact" : ""}${overdue ? " order-card--overdue" : ""}${toDeliver ? " order-card--todeliver" : ""}`}>
      <header className="order-card__head">
        <div>
          <h3>
            <Store aria-hidden="true" /> {order.contactName}
          </h3>
          <p>
            {order.dueDate ? (
              <span className={overdue ? "is-overdue" : ""}>
                <CalendarClock aria-hidden="true" /> {overdue ? "Vencido · " : "Para el "}
                {formatShortDate(order.dueDate)}
              </span>
            ) : (
              <span>Sin fecha</span>
            )}
            {open && <span> · {pendingLines === 1 ? "1 línea pendiente" : `${pendingLines} líneas pendientes`}</span>}
            {toDeliver && <span className="order-badge order-badge--todeliver"> · Hecho, falta entregar</span>}
            {order.status === "completed" && order.deliveredAt && <span className="order-badge order-badge--done"> · Entregado</span>}
            {order.status === "cancelled" && <span className="order-badge"> · Cancelado</span>}
          </p>
          {(compact || !open) && order.deliverer && (
            <p className="order-card__deliverer">
              <Truck aria-hidden="true" /> Reparte {order.deliverer}
            </p>
          )}
          {open && !compact && !editing && (
            <label className="order-card__deliverer">
              <Truck aria-hidden="true" /> <span>Reparte</span>
              <select
                value={order.deliverer ?? ""}
                disabled={assign.isPending}
                aria-label={`Quién reparte el pedido de ${order.contactName}`}
                onChange={(event) => assign.mutate((event.target.value || null) as Deliverer | null)}
              >
                <option value="">Sin asignar</option>
                {DELIVERERS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>
      {order.notes && !compact && <p className="order-card__notes">{order.notes}</p>}
      {editing && !compact && <OrderEditor order={order} onClose={() => setEditing(false)} />}
      <ul className="order-lines">
        {order.lines.map((line) => (
          <LineProgress key={line.id} order={order} line={line} readOnly={!editable} compact={compact} />
        ))}
      </ul>
      {order.status === "completed" && (
        <div className="order-card__deliver">
          {toDeliver ? (
            <button type="button" className="order-btn order-btn--primary" disabled={deliver.isPending} onClick={() => deliver.mutate(true)}>
              <PackageCheck aria-hidden="true" /> Marcar entregado
            </button>
          ) : (
            <button type="button" className="order-btn order-btn--quiet" disabled={deliver.isPending} onClick={() => deliver.mutate(false)}>
              <RotateCcw aria-hidden="true" /> Deshacer entrega
            </button>
          )}
          {deliver.isError && <span role="alert">No se pudo guardar.</span>}
        </div>
      )}
      {!compact && (editable || order.status === "cancelled") && (
        <footer className="order-card__foot">
          {editable && !editing && (
            <button type="button" className="order-btn" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" /> Editar pedido
            </button>
          )}
          {order.status === "cancelled" && (
            <button type="button" className="order-btn" disabled={reopen.isPending} onClick={() => reopen.mutate()}>
              <RotateCcw aria-hidden="true" /> Reabrir pedido
            </button>
          )}
          {open && <button
            type="button"
            className="order-btn order-btn--quiet"
            disabled={cancel.isPending}
            onClick={async () => {
              if (await askConfirm(`¿Cancelar el pedido de ${order.contactName}?`, { danger: true })) cancel.mutate();
            }}
          >
            <X aria-hidden="true" /> Cancelar pedido
          </button>}
        </footer>
      )}
      {order.history && order.history.length > 0 && !compact && (
        <details className="order-history">
          <summary>Historial de avances</summary>
          <ul>
            {order.history.slice(0, 10).map((event, index) => (
              <li key={`${event.createdAt}-${index}`}>
                {event.createdByName}: {Number(event.delta) > 0 ? "+" : ""}
                {event.delta} {event.description}
                {event.note ? ` · ${event.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
