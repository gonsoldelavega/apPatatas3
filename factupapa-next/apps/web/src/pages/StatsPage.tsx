import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Sparkles } from "lucide-react";
import { useState } from "react";
import { statsApi } from "../api/services";
import { compare, changeText, shortDay, splitWeeks, weekLabel, type Comparison, type ProductSeries, type Trend } from "../stats/stats-helpers";
import { EmptyState } from "../ui/EmptyState";
import { LoadingScreen } from "../ui/LoadingScreen";
import "../stats/stats.css";

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const money2 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const number = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

type Metric = "orders" | "kg" | "sales" | "margin";

const METRICS: Array<{ id: Metric; label: string; format: (value: number) => string }> = [
  { id: "orders", label: "Pedidos", format: (value) => String(Math.round(value)) },
  { id: "kg", label: "Kilos vendidos", format: (value) => `${number.format(value)} kg` },
  { id: "sales", label: "Ventas", format: (value) => money.format(value) },
  { id: "margin", label: "Margen", format: (value) => money.format(value) },
];

function TrendBadge({ comparison, goodWhenUp = true }: { comparison: Comparison; goodWhenUp?: boolean }) {
  const Icon = comparison.trend === "up" ? ArrowUpRight : comparison.trend === "down" ? ArrowDownRight : comparison.trend === "new" ? Sparkles : ArrowRight;
  const good = comparison.trend === "up" ? goodWhenUp : comparison.trend === "down" ? !goodWhenUp : null;
  const tone: Trend | "good" | "bad" | "neutral" = good === null ? "neutral" : good ? "good" : "bad";
  return (
    <span className={`stats-trend stats-trend--${tone}`}>
      <Icon aria-hidden="true" /> {changeText(comparison)}
    </span>
  );
}

export function StatsPage() {
  const stats = useQuery({ queryKey: ["stats-weekly"], queryFn: () => statsApi.weekly(8) });
  const [metric, setMetric] = useState<Metric>("sales");
  if (stats.isLoading) return <LoadingScreen label="Cargando estadísticas" />;
  if (stats.isError || !stats.data)
    return (
      <div className="page">
        <EmptyState title="No se pudieron cargar las estadísticas" description="Inténtalo de nuevo en un momento." />
      </div>
    );

  const { weeks, products } = stats.data;
  const { current, last, previous } = splitWeeks(weeks);
  const value = (week: (typeof weeks)[number], id: Metric) =>
    id === "orders" ? week.orders : id === "kg" ? week.salesKg : id === "sales" ? week.salesBase : week.margin;
  const metricInfo = METRICS.find((item) => item.id === metric)!;
  const maxValue = Math.max(1, ...weeks.map((week) => Math.max(0, value(week, metric))));
  const hasData = weeks.some((week) => week.orders > 0 || week.salesBase > 0);
  const marginPct = last && last.marginBase > 0 ? (last.margin / last.marginBase) * 100 : null;

  const productRows = products
    .map((product: ProductSeries) => {
      const series = product.weeks;
      const lastCell = series[series.length - 2];
      const compareWith = series.slice(Math.max(0, series.length - 6), series.length - 2).map((cell) => cell.qty);
      return {
        product,
        last: lastCell,
        now: series[series.length - 1],
        comparison: compare(lastCell?.qty ?? 0, compareWith),
      };
    })
    .filter((row) => (row.last?.qty ?? 0) > 0 || (row.now?.qty ?? 0) > 0 || row.comparison.average > 0);

  return (
    <div className="page stats-page">
      <header className="page-heading">
        <h1>
          <BarChart3 aria-hidden="true" /> Estadísticas
        </h1>
        <p>
          Cómo vamos semana a semana (de lunes a domingo). Se compara la última semana completa con la media de las
          cuatro anteriores. Cifras sin IVA.
        </p>
      </header>

      {!hasData ? (
        <EmptyState title="Todavía no hay datos" description="Aparecerán en cuanto haya pedidos y albaranes o facturas emitidas." />
      ) : (
        <>
          <section className="stats-card" aria-labelledby="stats-now">
            <h2 id="stats-now">Última semana completa{last ? `: ${weekLabel(last.weekStart)}` : ""}</h2>
            <div className="stats-kpis">
              {last &&
                METRICS.map((item) => {
                  const comparison = compare(value(last, item.id), previous.map((week) => value(week, item.id)));
                  return (
                    <div className="stats-kpi" key={item.id}>
                      <small>{item.label}</small>
                      <strong>{item.format(value(last, item.id))}</strong>
                      <TrendBadge comparison={comparison} />
                      {current && <span className="stats-kpi__now">Esta semana, hasta hoy: {item.format(value(current, item.id))}</span>}
                    </div>
                  );
                })}
            </div>
            {marginPct !== null && (
              <p className="stats-note">
                Margen de la semana: {number.format(marginPct)} % de las ventas con coste conocido. Es una estimación con el
                coste medio de compra de cada producto.
              </p>
            )}
          </section>

          <section className="stats-card" aria-labelledby="stats-weeks">
            <h2 id="stats-weeks">Semana a semana</h2>
            <div className="stats-tabs" role="group" aria-label="Qué mostrar">
              {METRICS.map((item) => (
                <button key={item.id} type="button" aria-pressed={metric === item.id} onClick={() => setMetric(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <ul className="stats-bars">
              {weeks.map((week, index) => {
                const amount = value(week, metric);
                const isCurrent = index === weeks.length - 1;
                return (
                  <li key={week.weekStart} className={isCurrent ? "is-current" : undefined}>
                    <span className="stats-bars__label">
                      {shortDay(week.weekStart)}
                      {isCurrent ? " · en curso" : ""}
                    </span>
                    <span className="stats-bars__track" aria-hidden="true">
                      <span style={{ width: `${Math.max(0, (amount / maxValue) * 100)}%` }} />
                    </span>
                    <strong>{metricInfo.format(amount)}</strong>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="stats-card" aria-labelledby="stats-products">
            <h2 id="stats-products">Por tipo de producto</h2>
            {productRows.length === 0 ? (
              <p className="stats-note">Sin ventas por producto en estas semanas.</p>
            ) : (
              <ul className="stats-products">
                {productRows.map(({ product, last: lastCell, now, comparison }) => {
                  const qty = lastCell?.qty ?? 0;
                  const bags = product.bagKg ? qty / product.bagKg : null;
                  const unit = product.unit === "kg" ? "kg" : (product.unit ?? "");
                  const perUnit = lastCell && qty > 0 && lastCell.margin !== null ? lastCell.margin / qty : null;
                  return (
                    <li key={product.key}>
                      <div className="stats-products__head">
                        <strong>{product.name}</strong>
                        <TrendBadge comparison={comparison} />
                      </div>
                      <p>
                        Última semana: <b>{number.format(qty)} {unit}</b>
                        {bags !== null && <> ({number.format(bags)} bolsas)</>} · media anterior {number.format(comparison.average)} {unit}
                        {now && now.qty > 0 && <> · esta semana {number.format(now.qty)} {unit}</>}
                      </p>
                      <p>
                        Ventas {money.format(lastCell?.base ?? 0)}
                        {lastCell && lastCell.margin !== null ? (
                          <> · margen <b>{money.format(lastCell.margin)}</b>{perUnit !== null && <> ({money2.format(perUnit)}/{unit})</>}</>
                        ) : (
                          <> · margen sin calcular (falta el coste del producto)</>
                        )}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
