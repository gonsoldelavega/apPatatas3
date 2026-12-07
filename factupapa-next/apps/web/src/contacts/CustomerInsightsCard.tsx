import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, LineChart } from "lucide-react";
import { statsApi } from "../api/services";
import { changeText, compare, shortDay } from "../stats/stats-helpers";
import "../stats/stats.css";

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const CONFIDENCE = { alta: "fiabilidad alta", media: "fiabilidad media", baja: "pocos datos, orientativo" } as const;

/** Qué le vendemos, cuánto ganamos y cuánto va a pedir un cliente. Todo calculado con datos reales, sin IA. */
export function CustomerInsightsCard({ contactId }: { contactId: string }) {
  const query = useQuery({ queryKey: ["customer-insights", contactId], queryFn: () => statsApi.customer(contactId) });
  if (query.isLoading) return <section className="stats-card" aria-busy="true"><h2>Análisis del cliente</h2><p className="stats-note">Calculando…</p></section>;
  if (query.isError || !query.data) return null;
  const { thisMonth, previousMonth, previousMonthSamePoint, forecast, products } = query.data;
  const sales = compare(thisMonth.base, previousMonthSamePoint.base);
  const margin = compare(thisMonth.margin, previousMonthSamePoint.margin);
  const maxKg = Math.max(1, ...forecast.weeks.map((week) => week.kg), forecast.estimatedKgNextWeek);
  const marginPct = thisMonth.marginBase > 0 ? Math.round((thisMonth.margin / thisMonth.marginBase) * 100) : null;
  return (
    <section className="stats-card customer-insights" aria-labelledby="customer-insights-title">
      <h2 id="customer-insights-title">
        <LineChart aria-hidden="true" /> Análisis del cliente
      </h2>
      {forecast.lateToOrder && (
        <p className="stats-alert" role="status">
          <AlertTriangle aria-hidden="true" /> Lleva {forecast.daysSinceLastOrder} días sin pedir (suele pedir cada {number.format(forecast.usualGapDays ?? 0)}). Conviene llamarle.
        </p>
      )}
      <div className="stats-kpis">
        <div className="stats-kpi">
          <small>Ventas este mes</small>
          <strong>{money.format(thisMonth.base)}</strong>
          <span className={`stats-trend stats-trend--${sales.trend === "up" ? "good" : sales.trend === "down" ? "bad" : "neutral"}`}>{changeText(sales)}</span>
          <span className="stats-kpi__ref">A esta altura del mes pasado: <b>{money.format(previousMonthSamePoint.base)}</b> · mes pasado entero: <b>{money.format(previousMonth.base)}</b></span>
        </div>
        <div className="stats-kpi">
          <small>Ganancia estimada este mes</small>
          <strong>{money.format(thisMonth.margin)}</strong>
          <span className={`stats-trend stats-trend--${margin.trend === "up" ? "good" : margin.trend === "down" ? "bad" : "neutral"}`}>{changeText(margin)}</span>
          <span className="stats-kpi__ref">{marginPct !== null ? `${marginPct} % sobre lo vendido · ` : ""}mes pasado entero: <b>{money.format(previousMonth.margin)}</b></span>
        </div>
        <div className="stats-kpi">
          <small>Pedirá la próxima semana</small>
          <strong>{number.format(forecast.estimatedKgNextWeek)} kg</strong>
          <span className="stats-kpi__ref">
            Media de las últimas 4 semanas ({number.format(forecast.minKg)}–{number.format(forecast.maxKg)} kg) · {CONFIDENCE[forecast.confidence]}
          </span>
        </div>
        <div className="stats-kpi">
          <small>Esta semana lleva</small>
          <strong>{number.format(forecast.thisWeekKg)} kg</strong>
          <span className="stats-kpi__ref">
            {forecast.thisWeekOrders} pedido(s) · media {number.format(forecast.avgOrdersPerWeek)} pedidos y {number.format(forecast.avgKgPerWeek)} kg por semana
            {forecast.lastOrderDate ? ` · último pedido ${shortDay(forecast.lastOrderDate)}` : ""}
          </span>
        </div>
      </div>
      <ol className="stats-days stats-days--weeks" aria-label="Kilos pedidos por semana (últimas 8 semanas y estimación)">
        {[...forecast.weeks, { weekStart: "", orders: 0, kg: forecast.estimatedKgNextWeek }].map((week, index, all) => {
          const isForecast = index === all.length - 1;
          return (
            <li key={week.weekStart || "next"} className={isForecast ? "is-today" : undefined}>
              <span className="stats-days__value">{number.format(week.kg)}</span>
              <span className="stats-days__bars" role="img" aria-label={isForecast ? `Próxima semana, estimado ${number.format(week.kg)} kg` : `Semana del ${shortDay(week.weekStart)}, ${number.format(week.kg)} kg`}>
                <span className={`stats-days__bar ${isForecast ? "stats-days__bar--this" : "stats-days__bar--last"}`} style={{ height: `${(week.kg / maxKg) * 100}%`, width: "70%", maxWidth: "28px" }} />
              </span>
              <span className="stats-days__label">{isForecast ? "Próx." : shortDay(week.weekStart)}</span>
            </li>
          );
        })}
      </ol>
      {products.length > 0 && (
        <div>
          <h3 className="stats-subtitle">Lo que más compra (90 días)</h3>
          <ul className="stats-products">
            {products.map((product) => (
              <li key={product.key}>
                <div className="stats-products__head"><strong>{product.name}</strong><span>{money.format(product.base)} · {number.format(product.kg)} kg</span></div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="stats-note">El margen es una estimación con el coste de compra medio. La previsión es la media de las últimas 4 semanas: no tiene en cuenta festivos ni cambios del cliente.</p>
    </section>
  );
}
