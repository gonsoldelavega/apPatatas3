import { DEFAULT_STATE, normalizeState, type CalcState } from "./cost-calc";

const STATE_KEY = "factupapa-cost-calculator";
const SAVED_KEY = "factupapa-cost-calculator-saved";

export interface SavedQuote {
  id: string;
  name: string;
  savedAt: string;
  profitWeek: number;
  marginPerBag: number;
  state: CalcState;
}

export function loadState(): CalcState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    return raw ? normalizeState(JSON.parse(raw)) : structuredClone(DEFAULT_STATE);
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function storeState(state: CalcState) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* almacenamiento no disponible: la calculadora sigue funcionando sin guardar */
  }
}

export function loadSaved(): SavedQuote[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
      .map((item) => ({ ...item, state: normalizeState(item.state) }));
  } catch {
    return [];
  }
}

export function storeSaved(items: SavedQuote[]) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    /* ver storeState */
  }
}
