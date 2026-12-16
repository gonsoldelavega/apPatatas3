/** Reglas de negocio del portal que dependen del tipo de producto (se deducen del nombre). */
const normalize = (value: string): string => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface ProductRules {
  /** Todo lo que no es patata (ajo, cebolla, lechuga, limones, col…): el precio cambia a diario, se pide "a consultar". */
  priceOnRequest: boolean;
  /** Días mínimos de antelación para la entrega (1 = a partir de mañana). */
  leadDays: number;
}

export const PEELED_LEAD_DAYS = 2;

/** Patata, por la palabra o por su variedad/formato habitual (una «Agria» es patata aunque no ponga «patata»). */
const POTATO = /\b(patatas?|agrias?|mona ?lisas?|kennebec|spunta|pontiac|jaerla|caesar|baston(?:es)?|gajos?|panaderas?|bravas?)\b/;

export function productRules(name: string): ProductRules {
  const text = normalize(name);
  const core = POTATO.test(text);
  const peeledAllium = /\b(ajo|ajos|cebolla|cebollas)\b/.test(text) && /\bpelad[oa]s?\b/.test(text);
  return { priceOnRequest: !core, leadDays: peeledAllium ? PEELED_LEAD_DAYS : 1 };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DELIVERY_EARLIEST = "05:00";
export const DELIVERY_LATEST = "23:00";

/** Horario de reparto que pide el cliente: de/hasta, orientativo. */
export function validDeliveryWindow(from: unknown, to: unknown): from is string {
  return typeof from === "string" && typeof to === "string" && HHMM.test(from) && HHMM.test(to)
    && from >= DELIVERY_EARLIEST && to <= DELIVERY_LATEST && minutes(to) - minutes(from) >= 15;
}
const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function windowText(from: string | null, to: string | null): string {
  return from && to ? `${from.slice(0, 5)} – ${to.slice(0, 5)}` : "";
}
