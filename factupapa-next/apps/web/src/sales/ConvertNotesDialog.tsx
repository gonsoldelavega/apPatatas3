import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { deliveryNotesApi, invoicesApi } from "../api/services";
import type { DeliveryNote, Invoice } from "../api/types";
import { Button } from "../ui/Button";
import { SelectField } from "../ui/SelectField";
import { PERIOD_KIND_OPTIONS, inferPeriodKind, type PeriodKind } from "../utils/invoice-period";
import { formatDate, formatDocumentNumber, formatMoney } from "../utils/format";
import { sameWeekIds, sumMoney } from "./convert-helpers";

interface ConvertNotesDialogProps {
  note: DeliveryNote;
  series: string;
  issueDate: string;
  onClose: () => void;
  onCreated: (invoice: Invoice) => void;
}

/**
 * «Convertir en factura» de un albarán: permite agrupar en la misma factura otros albaranes emitidos
 * y todavía sin facturar del mismo cliente. Por defecto marca los de la misma semana (lunes a domingo).
 */
export function ConvertNotesDialog({ note, series, issueDate, onClose, onCreated }: ConvertNotesDialogProps) {
  const queryClient = useQueryClient();
  const pending = useQuery({
    queryKey: ["delivery-notes", "pending-for-contact", note.contactId],
    queryFn: () => deliveryNotesApi.list({ contactId: note.contactId, status: "issued", pageSize: 100 }),
  });
  const notes = useMemo(() => {
    const items = pending.data?.items ?? [];
    const withCurrent = items.some((item) => item.id === note.id) ? items : [...items, note];
    return [...withCurrent].sort((a, b) => (a.issueDate === b.issueDate ? (a.number ?? 0) - (b.number ?? 0) : a.issueDate < b.issueDate ? -1 : 1));
  }, [pending.data, note]);
  const [checked, setChecked] = useState<string[]>([note.id]);
  const [initialised, setInitialised] = useState(false);
  const [kind, setKind] = useState<PeriodKind>("single");
  const [kindEdited, setKindEdited] = useState(false);

  useEffect(() => {
    if (initialised || !pending.data) return;
    setChecked(Array.from(new Set([note.id, ...sameWeekIds(note.issueDate, notes)])));
    setInitialised(true);
  }, [initialised, pending.data, notes, note.id, note.issueDate]);

  const toggle = (id: string) =>
    setChecked((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  const selected = notes.filter((item) => checked.includes(item.id));
  const total = sumMoney(selected.map((item) => item.subtotal));
  const suggestedKind = selected.length
    ? inferPeriodKind(selected[0]!.issueDate, selected[selected.length - 1]!.issueDate, selected.length)
    : "single";
  // Mientras no se elija a mano, el tipo sigue a los albaranes marcados (uno = única, una semana = semanal...).
  useEffect(() => {
    if (!kindEdited) setKind(suggestedKind);
  }, [kindEdited, suggestedKind]);

  const create = useMutation({
    mutationFn: () =>
      invoicesApi.fromDeliveryNotes({ deliveryNoteIds: selected.map((item) => item.id), series, issueDate, periodKind: kind }),
    onSuccess: async (created) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["delivery-notes"] }),
        queryClient.invalidateQueries({ queryKey: ["invoices"] }),
        queryClient.invalidateQueries({ queryKey: ["delivery-notes", note.id] }),
      ]);
      onCreated(created);
    },
  });

  return createPortal(
    <div
      className="sheet-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="action-sheet convert-sheet" role="dialog" aria-modal="true" aria-labelledby="convert-title">
        <header>
          <div>
            <p className="eyebrow">Convertir en factura</p>
            <h2 id="convert-title">¿Qué albaranes incluyes?</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Cerrar">
            <X />
          </button>
        </header>
        <p className="convert-sheet__hint">
          Albaranes de este cliente sin facturar. Marca los que van en esta misma factura.
        </p>
        {pending.isLoading ? <p>Cargando albaranes…</p> : null}
        {pending.isError ? <p role="alert">No se pudieron cargar los demás albaranes del cliente.</p> : null}
        <ul className="convert-sheet__list">
          {notes.map((item) => (
            <li key={item.id}>
              <label>
                <input
                  type="checkbox"
                  checked={checked.includes(item.id)}
                  disabled={item.id === note.id && selected.length === 1}
                  onChange={() => toggle(item.id)}
                />
                <span>
                  <strong>{formatDocumentNumber(item.series, item.number)}</strong>
                  <small>{formatDate(item.issueDate)}</small>
                </span>
                <span className="convert-sheet__amount">{formatMoney(item.subtotal)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="convert-sheet__shortcuts">
          <button type="button" onClick={() => setChecked(Array.from(new Set([note.id, ...sameWeekIds(note.issueDate, notes)])))}>
            Misma semana
          </button>
          <button type="button" onClick={() => setChecked(notes.map((item) => item.id))}>
            Todos
          </button>
          <button type="button" onClick={() => setChecked([note.id])}>
            Solo este
          </button>
        </div>
        <SelectField
          label="Tipo de factura"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value as PeriodKind);
            setKindEdited(true);
          }}
        >
          {PERIOD_KIND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </SelectField>
        <div className="convert-sheet__total">
          <span>
            <strong>{selected.length}</strong> {selected.length === 1 ? "albarán" : "albaranes"} · base imponible
          </span>
          <strong>{formatMoney(total)}</strong>
        </div>
        {create.isError ? (
          <p role="alert" className="action-feedback action-feedback--error">
            No se pudo crear la factura. Revisa que los albaranes sigan sin facturar.
          </p>
        ) : null}
        <Button busy={create.isPending} disabled={selected.length === 0} onClick={() => create.mutate()}>
          Crear factura en borrador
        </Button>
      </section>
    </div>,
    document.body,
  );
}
