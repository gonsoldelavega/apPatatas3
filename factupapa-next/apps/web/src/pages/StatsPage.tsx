import { useQuery } from "@tanstack/react-query";
import { ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Sparkles } from "lucide-react";
import { useState } from "react";
import { statsApi } from "../api/services";
import {
  WEEKDAYS_LONG,
  WEEKDAYS_SHORT,
  changeText,
  compare,
  cumulative,
  metricValue,
  reachedPct,
  shortDay,
  sumUpTo,
  type Comparison,
  type Metric,
} from "../stats/stats-helpers";
import { StatsExplorer } from "../stats/StatsExplorer";
import { WeeklyBags } from "../stats/WeeklyBags";
import { EmptyState } from "../ui/EmptyState";
import { LoadingScreen } from "../ui/LoadingScreen";
import "../stats/stats.css";

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });

const METRICS: Array<{ id: Metric; label: string; format: (value: number) => string }> = [
  { id: "orders", label: "Pedidos", format: (value) => String(Math.round(value)) },
  { id: "kg", label: "Kilos vendidos", format: (value) => `${number.format(value)} kg` },
  { id: "sales", label: "Ventas", format: (value) => money.format(value) },
  { id: "margin", label: "Margen", format: (value) => money.format(value) },
];

function Trend({ comparison }: { comparison: Comparison }) {
  const Icon = comparison.trend === "up" ? ArrowUpRight : comparison.trend === "down" ? ArrowDownRight : comparison.trend === "new" ? Sparkles : ArrowRight;
  const tone = comparison.trend === "up" ? "good" : comparison.trend === "down" ? "bad" : "neutral";
  return (
    <span className={`stats-trend stats-trend--${tone}`}>
      <Icon aria-hidden="true" /> {changeText(comparison)}
    </span>
  );
}

function WeekView() {
  const stats = useQuery({ queryKey: ["stats-live"], queryFn: statsApi.live, refetchInterval: 120_000 });
  const [metric, setMetric] = useState<Metric>("sales");
  const [cumulativeMode, setCumulativeMode] = useState(true);
  // «Misma altura»: hasta el mismo día de la semana pasada. «Entera»: contra la semana pasada completa.
  const [againstWhole, setAgainstWhole] = useState(false);

  if (stats.isLoading) return <LoadingScreen label="Cargando estadísticas" />;
  if (stats.isError || !stats.data)
    return (
      <div className="page">
        <EmptyState title="No se pudieron cargar las estadísticas" description="Inténtalo de nuevo en un momento." />
      </div>
    );

  const { days, dayIndex, products } = stats.data;
  const [lastWeek, thisWeek] = days;
  const dayName = WEEKDAYS_LONG[dayIndex];
  const hasData = days.flat().some((day) => day.orders > 0 || day.salesBase > 0);

  const thisSoFar = (id: Metric) => sumUpTo(thisWeek, dayIndex, (day) => metricValue(day, id));
  const lastSamePoint = (id: Metric) => sumUpTo(lastWeek, dayIndex, (day) => metricValue(day, id));
  const lastWhole = (id: Metric) => sumUpTo(lastWeek, 6, (day) => metricValue(day, id));
  const reference = (id: Metric) => (againstWhole ? lastWhole(id) : lastSamePoint(id));

  const metricInfo = METRICS.find((item) => item.id === metric)!;
  const lastSeries = lastWeek.map((day) => metricValue(day, metric));
  const thisSeries = thisWeek.map((day, index) => (index <= dayIndex ? metricValue(day, metric) : 0));
  const lastShown = cumulativeMode ? cumulative(lastSeries) : lastSeries;
  const thisShown = cumulativeMode ? cumulative(thisSeries) : thisSeries;
  const maxValue = Math.max(1, ...lastShown, ...thisShown);

  const productRows = products
    .map((product) => {
      const pick = (week: number, to: number) => product.days[week as 0 | 1].slice(0, to + 1).reduce((sum, day) => sum + day.qty, 0);
      const pickBase = (week: number, to: number) => product.days[week as 0 | 1].slice(0, to + 1).reduce((sum, day) => sum + day.base, 0);
      const pickMargin = (week: number, to: number) => product.days[week as 0 | 1].slice(0, to + 1).reduce((sum, day) => sum + (day.margin ?? 0), 0);
      const hasCost = product.days.flat().some((day) => day.margin !== null);
      const now = pick(1, dayIndex);
      const before = againstWhole ? pick(0, 6) : pick(0, dayIndex);
      return {
        product,
        now,
        before,
        nowBase: pickBase(1, dayIndex),
        beforeBase: againstWhole ? pickBase(0, 6) : pickBase(0, dayIndex),
        nowMargin: hasCost ? pickMargin(1, dayIndex) : null,
        beforeMargin: hasCost ? (againstWhole ? pickMargin(0, 6) : pickMargin(0, dayIndex)) : null,
        comparison: compare(now, before),
      };
    })
    .filter((row) => row.now > 0 || row.before > 0 || row.nowBase > 0 || row.beforeBase > 0)
    .sort((a, b) => b.now + b.before - (a.now + a.before));

  return (
    <div className="stats-week">

      {!hasData ? (
        <EmptyState title="Todavía no hay datos" description="Aparecerán en cuanto haya pedidos y albaranes o facturas emitidas." />
      ) : (
        <>
          <div className="stats-tabs" role="group" aria-label="Con qué comparar">
            <button type="button" aria-pressed={!againstWhole} onClick={() => setAgainstWhole(false)}>
              A esta misma altura (hasta el {dayName})
            </button>
            <button type="button" aria-pressed={againstWhole} onClick={() => setAgainstWhole(true)}>
              Semana pasada entera
            </button>
          </div>

          <section className="stats-card" aria-labelledby="stats-now">
            <h2 id="stats-now">
              Esta semana, del lunes al {dayName}, frente a la anterior
            </h2>
            <div className="stats-kpis">
              {METRICS.map((item) => {
                const value = thisSoFar(item.id);
                const comparison = compare(value, reference(item.id));
                const whole = lastWhole(item.id);
                const reached = reachedPct(value, whole);
                return (
                  <div className="stats-kpi" key={item.id}>
                    <small>{item.label}</small>
                    <strong>{item.format(value)}</strong>
                    <Trend comparison={comparison} />
                    <span className="stats-kpi__ref">
                      {againstWhole ? "Semana pasada entera" : `Semana pasada, hasta el ${dayName}`}: <b>{item.format(reference(item.id))}</b>
                    </span>
                    {reached !== null && (
                      <span className="stats-kpi__ref">
                        Llevamos el {reached} % de lo que fue la semana pasada entera ({item.format(whole)})
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="stats-note">Hoy todavía no ha terminado: las cifras de hoy irán subiendo durante el día.</p>
          </section>

          <section className="stats-card" aria-labelledby="stats-chart">
            <h2 id="stats-chart">Día a día</h2>
            <div className="stats-tabs" role="group" aria-label="Qué mostrar">
              {METRICS.map((item) => (
                <button key={item.id} type="button" aria-pressed={metric === item.id} onClick={() => setMetric(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
            <div className="stats-tabs" role="group" aria-label="Cómo mostrarlo">
              <button type="button" aria-pressed={cumulativeMode} onClick={() => setCumulativeMode(true)}>
                Acumulado
              </button>
              <button type="button" aria-pressed={!cumulativeMode} onClick={() => setCumulativeMode(false)}>
                Cada día
              </button>
            </div>
            <div className="stats-legend" aria-hidden="true">
              <span className="stats-legend__last">Semana pasada</span>
              <span className="stats-legend__this">Esta semana</span>
            </div>
            <ol className="stats-days" aria-label={`${metricInfo.label}, esta semana y la anterior, de lunes a domingo`}>
              {WEEKDAYS_SHORT.map((label, index) => {
                const isToday = index === dayIndex;
                const future = index > dayIndex;
                return (
                  <li key={label} className={isToday ? "is-today" : future ? "is-future" : undefined}>
                    <span className="stats-days__value">{future ? "" : metricInfo.format(thisShown[index]!)}</span>
                    <span className="stats-days__bars" role="img" aria-label={`${label}: esta semana ${future ? "aún no" : metricInfo.format(thisShown[index]!)}, semana pasada ${metricInfo.format(lastShown[index]!)}`}>
                      <span className="stats-days__bar stats-days__bar--last" style={{ height: `${(lastShown[index]! / maxValue) * 100}%` }} />
                      <span className="stats-days__bar stats-days__bar--this" style={{ height: `${future ? 0 : (thisShown[index]! / maxValue) * 100}%` }} />
                    </span>
                    <span className="stats-days__label">{label}</span>
                    <span className="stats-days__date">{shortDay(thisWeek[index]!.date)}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="stats-card" aria-labelledby="stats-products">
            <h2 id="stats-products">Por tipo de producto</h2>
            {productRows.length === 0 ? (
              <p className="stats-note">Sin ventas por producto en estas dos semanas.</p>
            ) : (
              <ul className="stats-products">
                {productRows.map(({ product, now, before, nowBase, beforeBase, nowMargin, beforeMargin, comparison }) => {
                  const unit = product.unit === "kg" ? "kg" : (product.unit ?? "");
                  const max = Math.max(now, before, 0.001);
                  return (
                    <li key={product.key}>
                      <div className="stats-products__head">
                        <strong>{product.name}</strong>
                        <Trend comparison={comparison} />
                      </div>
                      <div className="stats-pair">
                        <span className="stats-pair__row">
                          <i>Esta semana</i>
                          <span className="stats-pair__bar"><span className="is-this" style={{ width: `${(now / max) * 100}%` }} /></span>
                          <b>{number.format(now)} {unit}{product.bagKg ? ` · ${number.format(now / product.bagKg)} bolsas` : ""}</b>
                        </span>
                        <span className="stats-pair__row">
                          <i>{againstWhole ? "Sem. pasada entera" : "Sem. pasada"}</i>
                          <span className="stats-pair__bar"><span className="is-last" style={{ width: `${(before / max) * 100}%` }} /></span>
                          <b>{number.format(before)} {unit}{product.bagKg ? ` · ${number.format(before / product.bagKg)} bolsas` : ""}</b>
                        </span>
                      </div>
                      <p>
                        Ventas {money.format(nowBase)} (antes {money.format(beforeBase)})
                        {nowMargin !== null && beforeMargin !== null ? (
                          <> · margen <b>{money.format(nowMargin)}</b> (antes {money.format(beforeMargin)})</>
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

function BagsView() {
  const query = useQuery({ queryKey: ["stats-weekly-volume"], queryFn: statsApi.weeklyVolume, staleTime: 60_000 });
  if (query.isLoading) return <LoadingScreen label="Cargando consumo semanal" />;
  if (query.isError || !query.data) return <EmptyState title="No se pudo cargar el consumo semanal" description="Inténtalo de nuevo en un momento." />;
  if (query.data.sales.length === 0) return <EmptyState title="Todavía no hay datos" description="Aparecerán con los albaranes y facturas emitidas." />;
  return <WeeklyBags data={query.data} />;
}

export function StatsPage() {
  const [view, setView] = useState<"explore" | "week" | "bags">("explore");
  return (
    <div className="page stats-page">
      <header className="page-heading">
        <h1>
          <BarChart3 aria-hidden="true" /> Estadísticas
        </h1>
      </header>
      <div className="stats-tabs" role="group" aria-label="Vista">
        <button type="button" aria-pressed={view === "explore"} onClick={() => setView("explore")}>
          Explorar
        </button>
        <button type="button" aria-pressed={view === "bags"} onClick={() => setView("bags")}>
          Bolsas por cliente
        </button>
        <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>
          Semana en directo
        </button>
      </div>
      <div key={view} className="view-swap">
        {view === "explore" ? <StatsExplorer /> : view === "bags" ? <BagsView /> : <WeekView />}
      </div>
    </div>
  );
}
