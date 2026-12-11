/**
 * Calculadora de costes: ¿cuánto gano con un pedido y a qué precio ofrecerlo?
 * Todo son cifras sin IVA. Los valores de partida vienen del Excel de márgenes del negocio y se pueden editar.
 */
export type VehicleKey = "furgoneta" | "furgon" | "frigo" | "camion" | "coche" | "otro";

/** Consumo orientativo en L/100 km por tipo de vehículo (el usuario pone el real). */
export const VEHICLES: Record<VehicleKey, { label: string; consumption: number | null }> = {
  furgoneta: { label: "Furgoneta pequeña", consumption: 8 },
  furgon: { label: "Furgón grande", consumption: 11 },
  frigo: { label: "Furgón frigorífico", consumption: 13 },
  camion: { label: "Camión ligero", consumption: 18 },
  coche: { label: "Coche", consumption: 6.5 },
  otro: { label: "Otro (pon el consumo)", consumption: null },
};

export interface TripInput {
  /** true = lo hace un transportista y cobra `carrierCost` por viaje. */
  carrier: boolean;
  vehicle: VehicleKey;
  consumption: number;
  /** Kilómetros de ida (la vuelta se suma sola). */
  km: number;
  fuelPrice: number;
  /** Desgaste y mantenimiento en €/km. */
  wear: number;
  tolls: number;
  hours: number;
  hourValue: number;
  carrierCost: number;
  tripsPerWeek: number;
  sharedWith: number;
}

export type BuiltinKey = "patata" | "bolsa" | "caja" | "luz" | "etiquetas" | "mano" | "transporte";

export interface CustomLine {
  id: string;
  label: string;
  on: boolean;
  amount: number;
  unit: "kg" | "bag" | "week";
}

/** Mano de obra: lo que cuesta pelar y preparar, y lo que le costaría al cliente hacerlo en su cocina. */
export interface LaborInput {
  /** Coste del trabajador (con seguridad social) en €/hora. */
  hourCost: number;
  /** Minutos que tardamos en preparar 1 kg con nuestra máquina. */
  ourMinPerKg: number;
  /** Minutos que tardaría el cliente en pelar y cortar 1 kg a mano en su cocina. */
  homeMinPerKg: number;
  /** Lo que paga el cliente por la patata sin pelar. */
  homePurchasePerKg: number;
  /** Merma al pelar en su cocina. */
  homeWastePct: number;
}

export interface CalcState {
  kg: number;
  /** Cómo se mide el pedido en pantalla: kilos o bolsas (internamente siempre son kilos). */
  qtyUnit: "kg" | "bag";
  price: number;
  targetMargin: number;
  bagKg: number;
  share1: number;
  purchasePerKg: number;
  wastePct: number;
  bagPrice: number;
  boxPrice: number;
  bagsPerBox: number;
  utilitiesPerKg: number;
  labelsPerKg: number;
  zonePerKg: number;
  enabled: Record<BuiltinKey, boolean>;
  transportMode: "zone" | "trip";
  trip: TripInput;
  labor: LaborInput;
  custom: CustomLine[];
}

export const DEFAULT_STATE: CalcState = {
  kg: 200,
  qtyUnit: "kg",
  price: 1.45,
  targetMargin: 0.3,
  bagKg: 2.5,
  share1: 50,
  purchasePerKg: 0.52,
  wastePct: 15,
  bagPrice: 0.1045,
  boxPrice: 0.6,
  bagsPerBox: 4,
  utilitiesPerKg: 0.043,
  labelsPerKg: 0,
  zonePerKg: 0.05,
  enabled: { patata: true, bolsa: true, caja: false, luz: true, etiquetas: false, mano: false, transporte: false },
  labor: { hourCost: 12, ourMinPerKg: 1.5, homeMinPerKg: 6, homePurchasePerKg: 0.7, homeWastePct: 15 },
  transportMode: "zone",
  trip: {
    carrier: false,
    vehicle: "furgoneta",
    consumption: 8,
    km: 100,
    fuelPrice: 1.5,
    wear: 0.1,
    tolls: 0,
    hours: 0,
    hourValue: 0,
    carrierCost: 60,
    tripsPerWeek: 1,
    sharedWith: 1,
  },
  custom: [],
};

const WEEKS_PER_MONTH = 52 / 12;
const finite = (value: number) => (Number.isFinite(value) ? value : 0);

/** Lo que cuesta cada viaje (ida y vuelta). */
export function tripCost(trip: TripInput): number {
  if (trip.carrier) return finite(trip.carrierCost);
  const km = finite(trip.km) * 2;
  return finite(km * ((trip.consumption / 100) * trip.fuelPrice + trip.wear) + trip.tolls + trip.hours * trip.hourValue);
}

export interface TripBreakdown {
  km: number;
  liters: number;
  fuel: number;
  wear: number;
  tolls: number;
  time: number;
  total: number;
}

export function tripBreakdown(trip: TripInput): TripBreakdown {
  const km = finite(trip.km) * 2;
  const liters = (km * trip.consumption) / 100;
  return {
    km,
    liters,
    fuel: liters * trip.fuelPrice,
    wear: km * trip.wear,
    tolls: trip.tolls,
    time: trip.hours * trip.hourValue,
    total: tripCost(trip),
  };
}

/** Coste por kilo del transporte: 0 si recogen ellos (la opción está desmarcada). */
export function transportPerKg(state: CalcState): number {
  if (!state.enabled.transporte) return 0;
  if (state.transportMode === "zone") return state.zonePerKg;
  if (state.kg <= 0) return 0;
  return finite((tripCost(state.trip) * state.trip.tripsPerWeek) / Math.max(1, state.trip.sharedWith) / state.kg);
}

export function builtinPerKg(state: CalcState, key: BuiltinKey): number {
  switch (key) {
    case "patata":
      return finite(state.purchasePerKg / (1 - state.wastePct / 100));
    case "bolsa":
      return finite(state.bagPrice / state.bagKg);
    case "caja":
      return finite(state.boxPrice / (state.bagsPerBox * state.bagKg));
    case "luz":
      return state.utilitiesPerKg;
    case "etiquetas":
      return state.labelsPerKg;
    case "mano":
      return finite((state.labor.ourMinPerKg / 60) * state.labor.hourCost);
    case "transporte":
      return transportPerKg(state);
  }
}

export interface HomeComparison {
  /** Patata que paga el cliente por cada kilo ya pelado (incluida la que se pierde en la merma). */
  potato: number;
  /** De lo anterior, lo que se va en merma. */
  waste: number;
  /** Su tiempo (o el de su trabajador) pelando y cortando. */
  labor: number;
  total: number;
  /** Lo que ahorra por kilo comprándonos a `price`. Negativo = le sale más caro con nosotros. */
  savingPerKg: number;
  savingPerBag: number;
  savingWeek: number;
  savingMonth: number;
}

/** Coste real por kilo para el cliente si lo prepara él en casa, frente a nuestro precio. Sin cifras internas nuestras. */
export function homeComparison(state: CalcState, price = state.price): HomeComparison {
  const { labor } = state;
  const wasteShare = Math.min(0.95, Math.max(0, labor.homeWastePct / 100));
  const potato = finite(labor.homePurchasePerKg / (1 - wasteShare));
  const total = potato + finite((labor.homeMinPerKg / 60) * labor.hourCost);
  const savingPerKg = total - price;
  return {
    potato,
    waste: potato - labor.homePurchasePerKg,
    labor: total - potato,
    total,
    savingPerKg,
    savingPerBag: savingPerKg * state.bagKg,
    savingWeek: savingPerKg * state.kg,
    savingMonth: savingPerKg * state.kg * WEEKS_PER_MONTH,
  };
}

export function customPerKg(state: CalcState, line: CustomLine): number {
  if (line.unit === "bag") return finite(line.amount / state.bagKg);
  if (line.unit === "week") return state.kg > 0 ? line.amount / state.kg : 0;
  return line.amount;
}

/** Coste por kilo: suma de lo que está marcado. */
export function costPerKg(state: CalcState): number {
  let total = 0;
  for (const key of Object.keys(state.enabled) as BuiltinKey[]) if (state.enabled[key]) total += builtinPerKg(state, key);
  for (const line of state.custom) if (line.on) total += customPerKg(state, line);
  return total;
}

export interface Quote {
  costPerKg: number;
  costPerBag: number;
  marginPerKg: number;
  marginPerBag: number;
  pricePerBag: number;
  salesWeek: number;
  costWeek: number;
  profitWeek: number;
  profitMonth: number;
  partner1Week: number;
  partner2Week: number;
  partner1Month: number;
  partner2Month: number;
  bagsWeek: number;
  kgMonth: number;
}

export function quote(state: CalcState, price = state.price): Quote {
  const cost = costPerKg(state);
  const margin = price - cost;
  const week = margin * state.kg;
  const month = week * WEEKS_PER_MONTH;
  const share = Math.min(100, Math.max(0, state.share1)) / 100;
  return {
    costPerKg: cost,
    costPerBag: cost * state.bagKg,
    marginPerKg: margin,
    marginPerBag: margin * state.bagKg,
    pricePerBag: price * state.bagKg,
    salesWeek: price * state.kg,
    costWeek: cost * state.kg,
    profitWeek: week,
    profitMonth: month,
    partner1Week: week * share,
    partner2Week: week * (1 - share),
    partner1Month: month * share,
    partner2Month: month * (1 - share),
    bagsWeek: state.bagKg > 0 ? state.kg / state.bagKg : 0,
    kgMonth: state.kg * WEEKS_PER_MONTH,
  };
}

/** Precio por kilo que da el margen buscado con los costes marcados. */
export function priceForMargin(state: CalcState, margin = state.targetMargin): number {
  return costPerKg(state) + margin;
}

export const PRICE_STEPS = [-0.1, -0.05, 0, 0.05, 0.1] as const;

/** Redondeo a céntimos para los precios que se proponen. */
export const roundCents = (value: number) => Math.round(value * 100) / 100;

/** Normaliza lo guardado en el navegador: completa campos que falten y descarta basura. */
export function normalizeState(raw: unknown): CalcState {
  const base = structuredClone(DEFAULT_STATE);
  if (!raw || typeof raw !== "object") return base;
  const input = raw as Partial<CalcState>;
  const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
  for (const key of [
    "kg", "price", "targetMargin", "bagKg", "share1", "purchasePerKg", "wastePct", "bagPrice", "boxPrice",
    "bagsPerBox", "utilitiesPerKg", "labelsPerKg", "zonePerKg",
  ] as const) base[key] = num(input[key], base[key]);
  if (base.bagKg <= 0) base.bagKg = DEFAULT_STATE.bagKg;
  if (base.bagsPerBox <= 0) base.bagsPerBox = DEFAULT_STATE.bagsPerBox;
  if (base.wastePct >= 100) base.wastePct = DEFAULT_STATE.wastePct;
  if (input.enabled && typeof input.enabled === "object")
    for (const key of Object.keys(base.enabled) as BuiltinKey[])
      if (typeof input.enabled[key] === "boolean") base.enabled[key] = input.enabled[key];
  if (input.labor && typeof input.labor === "object") {
    const labor = input.labor as Partial<LaborInput>;
    for (const key of ["hourCost", "ourMinPerKg", "homeMinPerKg", "homePurchasePerKg", "homeWastePct"] as const)
      base.labor[key] = num(labor[key], base.labor[key]);
    if (base.labor.homeWastePct >= 100) base.labor.homeWastePct = DEFAULT_STATE.labor.homeWastePct;
  }
  if (input.qtyUnit === "kg" || input.qtyUnit === "bag") base.qtyUnit = input.qtyUnit;
  if (input.transportMode === "zone" || input.transportMode === "trip") base.transportMode = input.transportMode;
  if (input.trip && typeof input.trip === "object") {
    const trip = input.trip as Partial<TripInput>;
    for (const key of ["consumption", "km", "fuelPrice", "wear", "tolls", "hours", "hourValue", "carrierCost", "tripsPerWeek", "sharedWith"] as const)
      base.trip[key] = num(trip[key], base.trip[key]);
    if (typeof trip.carrier === "boolean") base.trip.carrier = trip.carrier;
    if (trip.vehicle && trip.vehicle in VEHICLES) base.trip.vehicle = trip.vehicle;
  }
  if (Array.isArray(input.custom))
    base.custom = input.custom
      .filter((line): line is CustomLine => Boolean(line) && typeof line.id === "string")
      .map((line) => ({
        id: line.id,
        label: typeof line.label === "string" ? line.label : "Otro coste",
        on: line.on !== false,
        amount: num(line.amount, 0),
        unit: line.unit === "bag" || line.unit === "week" ? line.unit : "kg",
      }));
  return base;
}
