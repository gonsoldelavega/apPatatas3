import { Calculator, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { NumberStepper } from "../calculator/NumberStepper";
import {
  DEFAULT_STATE,
  PRICE_STEPS,
  VEHICLES,
  builtinPerKg,
  customPerKg,
  homeComparison,
  priceForMargin,
  quote,
  roundCents,
  tripBreakdown,
  type BuiltinKey,
  type CalcState,
  type CustomLine,
  type LaborInput,
  type TripInput,
  type VehicleKey,
} from "../calculator/cost-calc";
import { loadSaved, loadState, storeSaved, storeState, type SavedQuote } from "../calculator/storage";
import { askConfirm } from "../ui/dialogs";
import "../calculator/calculator.css";

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const money3 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 3, maximumFractionDigits: 3 });
const number = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const eur = (value: number) => money.format(value);
const eur3 = (value: number) => money3.format(value);

const BUILTIN_LABELS: Record<BuiltinKey, string> = {
  patata: "Patata (con merma)",
  bolsa: "Bolsa de vacío",
  caja: "Caja de cartón",
  luz: "Luz y agua",
  etiquetas: "Etiquetas",
  mano: "Mano de obra",
  transporte: "Transporte / entrega",
};
const BUILTIN_ORDER: BuiltinKey[] = ["patata", "bolsa", "caja", "luz", "etiquetas", "mano", "transporte"];

function Cost({ label, sub, perKg, on, onToggle, children, onRemove }: {
  label: string;
  sub?: string;
  perKg: number;
  on: boolean;
  onToggle: (on: boolean) => void;
  children?: React.ReactNode;
  onRemove?: () => void;
}) {
  return (
    <div className={`calc-cost${on ? "" : " calc-cost--off"}`}>
      <label className="calc-cost__head">
        <input type="checkbox" checked={on} onChange={(event) => onToggle(event.target.checked)} />
        <span>
          <strong>{label}</strong>
          {sub ? <small>{sub}</small> : null}
        </span>
        <span className="calc-cost__value">{eur3(perKg)}/kg</span>
      </label>
      {onRemove ? (
        <button type="button" className="calc-cost__remove" aria-label={`Quitar ${label}`} onClick={onRemove}>
          <Trash2 aria-hidden="true" />
        </button>
      ) : null}
      {on && children ? <div className="calc-cost__fields">{children}</div> : null}
    </div>
  );
}

export function CostCalculatorPage() {
  const [state, setState] = useState<CalcState>(loadState);
  const [saved, setSaved] = useState<SavedQuote[]>(loadSaved);
  useEffect(() => storeState(state), [state]);
  useEffect(() => storeSaved(saved), [saved]);

  const patch = (changes: Partial<CalcState>) => setState((current) => ({ ...current, ...changes }));
  const patchTrip = (changes: Partial<TripInput>) => setState((current) => ({ ...current, trip: { ...current.trip, ...changes } }));
  const patchLabor = (changes: Partial<LaborInput>) => setState((current) => ({ ...current, labor: { ...current.labor, ...changes } }));
  const toggle = (key: BuiltinKey, on: boolean) => setState((current) => ({ ...current, enabled: { ...current.enabled, [key]: on } }));
  const patchLine = (id: string, changes: Partial<CustomLine>) =>
    setState((current) => ({ ...current, custom: current.custom.map((line) => (line.id === id ? { ...line, ...changes } : line)) }));

  const q = useMemo(() => quote(state), [state]);
  const wanted = priceForMargin(state);
  const wantedQuote = quote(state, wanted);
  const trip = tripBreakdown(state.trip);
  const home = homeComparison(state);

  const unitStep = (line: CustomLine) => (line.unit === "week" ? 5 : 0.01);

  return (
    <div className="page calc-page">
      <header className="page-heading">
        <h1>
          <Calculator aria-hidden="true" /> Calculadora de costes
        </h1>
        <p>Pon lo que te piden y mira cuánto cuesta cada bolsa y cuánto ganas. Todo sin IVA.</p>
      </header>

      <section className="calc-summary" aria-live="polite" aria-label="Resumen">
        <div className="calc-summary__key">
          <small>Lo ofreces a</small>
          <strong>{eur(state.price)}/kg</strong>
          <small>{eur(q.pricePerBag)} la bolsa</small>
        </div>
        <div className={q.profitWeek < 0 ? "calc-summary__loss" : undefined}>
          <small>Ganas a la semana</small>
          <strong>{eur(q.profitWeek)}</strong>
        </div>
        <div>
          <small>Cada socio, semana</small>
          <strong>{eur(q.profitWeek / 2)}</strong>
        </div>
        <p>
          Al mes: {eur(q.profitMonth)} en total · {eur(q.profitMonth / 2)} cada socio · {eur(q.marginPerBag)} por bolsa
        </p>
      </section>

      <div className="calc-columns">
      <div className="calc-col">
      <section className="calc-card" aria-labelledby="calc-ask">
        <h2 id="calc-ask">1 · ¿Qué te piden?</h2>
        <div className="calc-segment" role="group" aria-label="Medir el pedido en">
          <button type="button" aria-pressed={state.qtyUnit === "kg"} onClick={() => patch({ qtyUnit: "kg" })}>
            Kilos
          </button>
          <button type="button" aria-pressed={state.qtyUnit === "bag"} onClick={() => patch({ qtyUnit: "bag" })}>
            Bolsas
          </button>
        </div>
        {state.qtyUnit === "bag" ? (
          <NumberStepper
            label="Bolsas por semana"
            unit="bolsas"
            value={q.bagsWeek}
            step={1}
            slider={{ min: 0, max: 600 }}
            onChange={(bags) => patch({ kg: Math.round(bags * state.bagKg * 10_000) / 10_000 })}
          />
        ) : (
          <NumberStepper label="Kilos por semana" unit="kg" value={state.kg} step={state.bagKg} slider={{ min: 0, max: 1500 }} onChange={(kg) => patch({ kg })} />
        )}
        <NumberStepper label="Precio de venta" unit="€/kg" value={state.price} step={0.01} slider={{ min: 0.8, max: 2.5 }} onChange={(price) => patch({ price })} />
        <p className="calc-note">
          {number.format(q.bagsWeek)} bolsas de {number.format(state.bagKg)} kg = {number.format(state.kg)} kg a la semana · {number.format(q.kgMonth)} kg al mes
        </p>
      </section>

      <section className="calc-card" aria-labelledby="calc-costs">
        <h2 id="calc-costs">2 · ¿Cuánto te cuesta cada kilo?</h2>
        <p className="calc-note">Marca o desmarca lo que lleva este pedido. Toca − o + para cambiar cada importe.</p>

        {BUILTIN_ORDER.map((key) => {
          const on = state.enabled[key];
          const perKg = builtinPerKg(state, key);
          if (key === "patata")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Compra de patata" unit="€/kg" value={state.purchasePerKg} step={0.01} onChange={(purchasePerKg) => patch({ purchasePerKg })} />
                <NumberStepper label="Merma (pelado y recortes)" unit="%" value={state.wastePct} step={1} onChange={(wastePct) => patch({ wastePct: Math.min(wastePct, 95) })} />
              </Cost>
            );
          if (key === "bolsa")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Precio de la bolsa" unit="€/ud" value={state.bagPrice} step={0.005} onChange={(bagPrice) => patch({ bagPrice })} />
                <NumberStepper label="Kilos por bolsa" unit="kg" value={state.bagKg} step={0.5} onChange={(bagKg) => patch({ bagKg: Math.max(0.1, bagKg) })} />
              </Cost>
            );
          if (key === "caja")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Precio de la caja" unit="€/ud" value={state.boxPrice} step={0.05} onChange={(boxPrice) => patch({ boxPrice })} />
                <NumberStepper label="Bolsas por caja" unit="ud" value={state.bagsPerBox} step={1} onChange={(bagsPerBox) => patch({ bagsPerBox: Math.max(1, bagsPerBox) })} />
              </Cost>
            );
          if (key === "luz")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Luz y agua" unit="€/kg" value={state.utilitiesPerKg} step={0.005} onChange={(utilitiesPerKg) => patch({ utilitiesPerKg })} />
              </Cost>
            );
          if (key === "mano")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} sub={on ? undefined : "Desmarcado: no cuento mi tiempo"} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Coste del trabajador" unit="€/h" value={state.labor.hourCost} step={0.5} hint="Con seguridad social incluida." onChange={(hourCost) => patchLabor({ hourCost })} />
                <NumberStepper label="Tiempo en preparar 1 kg" unit="min/kg" value={state.labor.ourMinPerKg} step={0.25} hint="Pelar, cortar y envasar con tu máquina." onChange={(ourMinPerKg) => patchLabor({ ourMinPerKg })} />
              </Cost>
            );
          if (key === "etiquetas")
            return (
              <Cost key={key} label={BUILTIN_LABELS[key]} perKg={perKg} on={on} onToggle={(v) => toggle(key, v)}>
                <NumberStepper label="Etiquetas" unit="€/kg" value={state.labelsPerKg} step={0.005} onChange={(labelsPerKg) => patch({ labelsPerKg })} />
              </Cost>
            );
          return (
            <Cost
              key={key}
              label={BUILTIN_LABELS[key]}
              sub={on ? undefined : "Desmarcado: recogen ellos"}
              perKg={perKg}
              on={on}
              onToggle={(v) => toggle(key, v)}
            >
              <div className="calc-segment" role="group" aria-label="Tipo de transporte">
                <button type="button" aria-pressed={state.transportMode === "zone"} onClick={() => patch({ transportMode: "zone" })}>
                  Reparto en mi zona
                </button>
                <button type="button" aria-pressed={state.transportMode === "trip"} onClick={() => patch({ transportMode: "trip" })}>
                  Viaje con coste (ej. Nerja)
                </button>
              </div>
              {state.transportMode === "zone" ? (
                <NumberStepper label="Reparto en mi zona" unit="€/kg" value={state.zonePerKg} step={0.01} onChange={(zonePerKg) => patch({ zonePerKg })} />
              ) : (
                <>
                  <div className="calc-segment" role="group" aria-label="Quién hace el viaje">
                    <button type="button" aria-pressed={!state.trip.carrier} onClick={() => patchTrip({ carrier: false })}>
                      Mi vehículo
                    </button>
                    <button type="button" aria-pressed={state.trip.carrier} onClick={() => patchTrip({ carrier: true })}>
                      Transportista
                    </button>
                  </div>
                  {state.trip.carrier ? (
                    <NumberStepper label="Lo que cobra el transportista" unit="€/viaje" value={state.trip.carrierCost} step={5} onChange={(carrierCost) => patchTrip({ carrierCost })} />
                  ) : (
                    <>
                      <div className="calc-field">
                        <label htmlFor="calc-vehicle">Tipo de vehículo</label>
                        <select
                          id="calc-vehicle"
                          value={state.trip.vehicle}
                          onChange={(event) => {
                            const vehicle = event.target.value as VehicleKey;
                            const consumption = VEHICLES[vehicle].consumption;
                            patchTrip(consumption === null ? { vehicle } : { vehicle, consumption });
                          }}
                        >
                          {(Object.keys(VEHICLES) as VehicleKey[]).map((v) => (
                            <option key={v} value={v}>
                              {VEHICLES[v].label}
                            </option>
                          ))}
                        </select>
                        <small>Consumos orientativos: pon el real de tu vehículo.</small>
                      </div>
                      <NumberStepper label="Consumo" unit="L/100km" value={state.trip.consumption} step={0.5} onChange={(consumption) => patchTrip({ consumption })} />
                      <NumberStepper label="Distancia de ida" unit="km" value={state.trip.km} step={10} hint="Un sentido; la vuelta se suma sola. Mídela en Google Maps." onChange={(km) => patchTrip({ km })} />
                      <NumberStepper label="Precio del combustible" unit="€/L" value={state.trip.fuelPrice} step={0.01} hint="Pon el de tu gasolinera." onChange={(fuelPrice) => patchTrip({ fuelPrice })} />
                      <NumberStepper label="Desgaste y mantenimiento" unit="€/km" value={state.trip.wear} step={0.01} onChange={(wear) => patchTrip({ wear })} />
                      <NumberStepper label="Peajes y otros" unit="€/viaje" value={state.trip.tolls} step={1} onChange={(tolls) => patchTrip({ tolls })} />
                      <NumberStepper label="Horas del viaje" unit="h" value={state.trip.hours} step={0.5} onChange={(hours) => patchTrip({ hours })} />
                      <NumberStepper label="Valor de tu hora (0 = no cuenta)" unit="€/h" value={state.trip.hourValue} step={1} onChange={(hourValue) => patchTrip({ hourValue })} />
                    </>
                  )}
                  <NumberStepper label="Viajes por semana" unit="/sem" value={state.trip.tripsPerWeek} step={1} onChange={(tripsPerWeek) => patchTrip({ tripsPerWeek })} />
                  <NumberStepper label="Clientes que comparten viaje" unit="nº" value={state.trip.sharedWith} step={1} onChange={(sharedWith) => patchTrip({ sharedWith: Math.max(1, sharedWith) })} />
                  <dl className="calc-trip">
                    {state.trip.carrier ? null : (
                      <>
                        <div><dt>Kilómetros (ida y vuelta)</dt><dd>{number.format(trip.km)} km</dd></div>
                        <div><dt>Combustible</dt><dd>{eur(trip.fuel)} ({number.format(trip.liters)} L)</dd></div>
                        <div><dt>Desgaste</dt><dd>{eur(trip.wear)}</dd></div>
                        {trip.tolls ? <div><dt>Peajes y otros</dt><dd>{eur(trip.tolls)}</dd></div> : null}
                        {trip.time ? <div><dt>Tu tiempo</dt><dd>{eur(trip.time)}</dd></div> : null}
                      </>
                    )}
                    <div className="calc-trip__total"><dt>Cada viaje te cuesta</dt><dd>{eur(trip.total)}</dd></div>
                  </dl>
                </>
              )}
            </Cost>
          );
        })}

        {state.custom.map((line) => (
          <Cost
            key={line.id}
            label={line.label || "Otro coste"}
            perKg={customPerKg(state, line)}
            on={line.on}
            onToggle={(on) => patchLine(line.id, { on })}
            onRemove={() => setState((current) => ({ ...current, custom: current.custom.filter((item) => item.id !== line.id) }))}
          >
            <div className="calc-field">
              <label htmlFor={`calc-name-${line.id}`}>Nombre</label>
              <input id={`calc-name-${line.id}`} className="calc-text" value={line.label} onChange={(event) => patchLine(line.id, { label: event.target.value })} />
            </div>
            <div className="calc-field">
              <label htmlFor={`calc-unit-${line.id}`}>Se cuenta</label>
              <select id={`calc-unit-${line.id}`} value={line.unit} onChange={(event) => patchLine(line.id, { unit: event.target.value as CustomLine["unit"] })}>
                <option value="kg">€ por kilo</option>
                <option value="bag">€ por bolsa</option>
                <option value="week">€ por semana</option>
              </select>
            </div>
            <NumberStepper label="Importe" unit="€" value={line.amount} step={unitStep(line)} onChange={(amount) => patchLine(line.id, { amount })} />
          </Cost>
        ))}

        <button
          type="button"
          className="calc-add"
          onClick={() => setState((current) => ({ ...current, custom: [...current.custom, { id: `c${Date.now()}`, label: "Otro coste", on: true, amount: 0, unit: "kg" }] }))}
        >
          <Plus aria-hidden="true" /> Añadir coste
        </button>

        <div className="calc-total">
          <span>Te cuesta cada kilo</span>
          <strong>{eur3(q.costPerKg)}</strong>
          <span>Te cuesta cada bolsa</span>
          <strong>{eur(q.costPerBag)}</strong>
        </div>
      </section>

      </div>
      <div className="calc-col">
      <section className="calc-card" aria-labelledby="calc-profit">
        <h2 id="calc-profit">3 · Lo que ganas</h2>
        <p className={q.marginPerKg < 0 ? "calc-verdict calc-verdict--loss" : "calc-verdict"}>
          {q.marginPerKg < 0
            ? `Pierdes dinero con este precio: necesitas cobrar más de ${eur3(q.costPerKg)}/kg.`
            : `Ganas ${eur(q.profitWeek)} a la semana (${eur(q.marginPerBag)} por bolsa).`}
        </p>
        <table className="calc-table">
          <thead>
            <tr><th scope="col"><span className="sr-only">Concepto</span></th><th scope="col">Semana</th><th scope="col">Mes</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">Vendes (sin IVA)</th><td>{eur(q.salesWeek)}</td><td>{eur((q.salesWeek * 52) / 12)}</td></tr>
            <tr><th scope="row">Te cuesta</th><td>{eur(q.costWeek)}</td><td>{eur((q.costWeek * 52) / 12)}</td></tr>
            <tr className="calc-table__total"><th scope="row">Ganas en total</th><td>{eur(q.profitWeek)}</td><td>{eur(q.profitMonth)}</td></tr>
            <tr><th scope="row">Socio 1 ({number.format(state.share1)} %)</th><td>{eur(q.partner1Week)}</td><td>{eur(q.partner1Month)}</td></tr>
            <tr><th scope="row">Socio 2 ({number.format(100 - state.share1)} %)</th><td>{eur(q.partner2Week)}</td><td>{eur(q.partner2Month)}</td></tr>
            <tr><th scope="row">Margen por kilo</th><td colSpan={2}>{eur3(q.marginPerKg)}</td></tr>
            <tr><th scope="row">Margen por bolsa</th><td colSpan={2}>{eur(q.marginPerBag)}</td></tr>
          </tbody>
        </table>
        <NumberStepper label="Parte del socio 1" unit="%" value={state.share1} step={5} onChange={(share1) => patch({ share1: Math.min(100, share1) })} />

        <h3>Si cambias el precio (toca uno para probarlo)</h3>
        <div className="calc-whatif">
          {PRICE_STEPS.map((delta) => {
            const price = roundCents(state.price + delta);
            if (price <= 0) return null;
            const r = quote(state, price);
            return (
              <button key={delta} type="button" className={delta === 0 ? "is-current" : undefined} onClick={() => patch({ price })}>
                <span>{eur(price)}/kg{delta === 0 ? " (ahora)" : ""}</span>
                <span className={r.profitWeek < 0 ? "calc-neg" : undefined}>{eur(r.profitWeek)}/sem</span>
                <span className={r.profitMonth < 0 ? "calc-neg" : undefined}>{eur(r.profitMonth)}/mes</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="calc-card" aria-labelledby="calc-margin">
        <h2 id="calc-margin">4 · ¿Qué margen busco?</h2>
        <p className="calc-note">Pon el margen por kilo que quieres sacar y te digo a qué precio ofrecérselo y cuánto ganarías.</p>
        <NumberStepper label="Margen que busco por kilo" unit="€/kg" value={state.targetMargin} step={0.01} onChange={(targetMargin) => patch({ targetMargin })} />
        <div className="calc-offer">
          <small>Para ese margen, pide</small>
          <strong>{eur3(wanted)}/kg</strong>
          <span>= {eur(wanted * state.bagKg)} por bolsa de {number.format(state.bagKg)} kg</span>
          <span>
            Ganarías {eur(wantedQuote.profitWeek)} a la semana · {eur(wantedQuote.profitMonth)} al mes ({eur(wantedQuote.profitWeek / 2)} por socio y semana)
          </span>
          <small>
            Ahora tienes {eur3(q.marginPerKg)} de margen por kilo. Sin perder dinero: {eur3(q.costPerKg)}/kg ({eur(q.costPerBag)} la bolsa).
          </small>
          <button type="button" className="calc-primary" onClick={() => patch({ price: roundCents(wanted) })}>
            Usar este precio arriba
          </button>
        </div>
      </section>

      <section className="calc-card" aria-labelledby="calc-home">
        <h2 id="calc-home">5 · Para enseñar al cliente</h2>
        <p className="calc-note">Lo que le cuesta cada kilo si pela y corta la patata él mismo, frente a tu precio. No muestra tus costes.</p>
        <NumberStepper label="Patata que compra (sin pelar)" unit="€/kg" value={state.labor.homePurchasePerKg} step={0.05} onChange={(homePurchasePerKg) => patchLabor({ homePurchasePerKg })} />
        <NumberStepper label="Merma al pelar en su cocina" unit="%" value={state.labor.homeWastePct} step={1} onChange={(homeWastePct) => patchLabor({ homeWastePct: Math.min(homeWastePct, 95) })} />
        <NumberStepper label="Coste de su trabajador" unit="€/h" value={state.labor.hourCost} step={0.5} onChange={(hourCost) => patchLabor({ hourCost })} />
        <NumberStepper label="Tiempo que tarda en preparar 1 kg" unit="min/kg" value={state.labor.homeMinPerKg} step={0.5} hint="Pelar, lavar y cortar a mano." onChange={(homeMinPerKg) => patchLabor({ homeMinPerKg })} />
        <table className="calc-table calc-home">
          <thead>
            <tr><th scope="col">Por cada kilo listo para freír</th><th scope="col">Importe</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">Patata comprada</th><td>{eur3(state.labor.homePurchasePerKg)}</td></tr>
            <tr><th scope="row">Merma ({number.format(state.labor.homeWastePct)} % se tira)</th><td>{eur3(home.waste)}</td></tr>
            <tr><th scope="row">Su trabajador ({number.format(state.labor.homeMinPerKg)} min)</th><td>{eur3(home.labor)}</td></tr>
            <tr className="calc-table__total"><th scope="row">Le sale hacerlo en casa</th><td>{eur3(home.total)}</td></tr>
            <tr><th scope="row">Tu precio, ya pelada y envasada</th><td>{eur3(state.price)}</td></tr>
          </tbody>
        </table>
        <p className={home.savingPerKg < 0 ? "calc-verdict calc-verdict--loss" : "calc-verdict"}>
          {home.savingPerKg < 0
            ? `Con estos datos le sale más barato hacerlo él: ${eur3(-home.savingPerKg)}/kg menos.`
            : `Ahorra ${eur3(home.savingPerKg)}/kg: ${eur(home.savingPerBag)} por bolsa, ${eur(home.savingWeek)} a la semana y ${eur(home.savingMonth)} al mes.`}
        </p>
        <small className="calc-note">Todo sin IVA. Ajusta la merma y los minutos a lo que te cuente el cliente.</small>
      </section>

      <section className="calc-card" aria-labelledby="calc-saved">
        <h2 id="calc-saved">Presupuestos guardados</h2>
        <p className="calc-note">Se guardan solo en este dispositivo.</p>
        <button
          type="button"
          className="calc-primary"
          onClick={() =>
            setSaved((current) => [
              {
                id: `q${Date.now()}`,
                name: `${number.format(state.kg)} kg a ${eur(state.price)}/kg${state.enabled.transporte ? (state.transportMode === "trip" ? " · con viaje" : " · mi zona") : " · recogen"}`,
                savedAt: new Date().toISOString(),
                profitWeek: q.profitWeek,
                marginPerBag: q.marginPerBag,
                state,
              },
              ...current,
            ].slice(0, 30))
          }
        >
          Guardar este presupuesto
        </button>
        {saved.length === 0 ? <p className="calc-note">Aún no has guardado ninguno. Guarda cada oferta para compararlas.</p> : null}
        <ul className="calc-saved">
          {saved.map((item) => (
            <li key={item.id}>
              <span>
                <strong>{item.name}</strong>
                <small>Ganas {eur(item.profitWeek)}/semana · {eur(item.marginPerBag)} por bolsa</small>
              </span>
              <button type="button" onClick={() => { setState(item.state); window.scrollTo({ top: 0 }); }}>Abrir</button>
              <button type="button" aria-label={`Borrar ${item.name}`} onClick={() => setSaved((current) => current.filter((other) => other.id !== item.id))}>
                <Trash2 aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="calc-link" onClick={async () => {
            if (await askConfirm("¿Volver a los valores iniciales? Se pierden los cambios de la calculadora (los presupuestos guardados se mantienen).", { danger: true })) setState(structuredClone(DEFAULT_STATE));
          }}>
          Volver a los valores iniciales
        </button>
      </section>
      </div>
      </div>
    </div>
  );
}
