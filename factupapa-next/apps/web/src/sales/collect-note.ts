import type { QueryClient } from "@tanstack/react-query";
import { deliveryNotesApi } from "../api/services";
import { ledgerApi } from "../api/workspace";
import { askChoice, askConfirm } from "../ui/dialogs";

/** Se lanza cuando se cancela la pregunta de quién cobró. */
export class CollectCancelled extends Error {}

/** Pregunta qué núcleo ha cobrado (para anotar el ingreso en Cuentas). null si se cancela. */
export async function askCollectorSide(what: string): Promise<"side_a" | "side_b" | null> {
  const summary = await ledgerApi.summary();
  const side = await askChoice(`¿Quién ha cobrado ${what}? Se anotará el ingreso en Cuentas (si ya lo apuntaste a mano, no se repite).`, [
    { value: "side_a", label: summary.sideNames.side_a },
    { value: "side_b", label: summary.sideNames.side_b },
  ]);
  return side === "side_a" || side === "side_b" ? side : null;
}

/**
 * Marca un albarán como cobrado: pregunta qué núcleo lo cobró y el ingreso queda anotado solo en Cuentas.
 * Devuelve false si se cancela.
 */
export async function collectDeliveryNote(id: string, label: string, queryClient: QueryClient): Promise<boolean> {
  const side = await askCollectorSide(label);
  if (!side) return false;
  await deliveryNotesApi.setPaid(id, { paid: true, side });
  await refreshAfterPaid(queryClient, id);
  return true;
}

/** Quita el cobro de un albarán; también retira el ingreso que se anotó en Cuentas. */
export async function uncollectDeliveryNote(id: string, label: string, queryClient: QueryClient): Promise<boolean> {
  if (!(await askConfirm(`¿Quitar el cobro de ${label}? También se retira el ingreso de Cuentas.`, { danger: true }))) return false;
  await deliveryNotesApi.setPaid(id, { paid: false });
  await refreshAfterPaid(queryClient, id);
  return true;
}

const refreshAfterPaid = (queryClient: QueryClient, id: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["delivery-notes"] }),
    queryClient.invalidateQueries({ queryKey: ["albaranes", id] }),
    queryClient.invalidateQueries({ queryKey: ["ledger-summary"] }),
    queryClient.invalidateQueries({ queryKey: ["ledger-entries"] }),
  ]);
