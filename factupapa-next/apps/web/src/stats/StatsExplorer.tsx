import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { statsApi } from "../api/services";
import { EmptyState } from "../ui/EmptyState";
import { LoadingScreen } from "../ui/LoadingScreen";
import {
  PERIODS,
  bucketLabel,
  defaultGranularity,
  deltaPct,
  metricOf,
  monthlyFlow,
  periodRange,
  purchasesBySupplier,
  ranking,
  series,
  totalsFor,
  weekdayPattern,
  type ExploreMetric,
  type Filters,
  type Granularity,
} from "./explore";
import "./stats.css";

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
const METRICS: Array<{ id: ExploreMetric; label: string; fmt: (v: number) => string }> = [
  { id: "sales", label: "Ventas", fmt: (v) => eur.format(v) },
  { id: "kg", label: "Kilos", fmt: (v) => `${num.format(v)} kg` },
  { id: "orders", label: "Pedidos", fmt: (v) => String(Math.round(v)) },
  { id: "margin", label: "Margen", fmt: (v) => eur.format(v) },
];
const GRANS: Array<{ id: Granularity; label: string }> = [
  { id: "day", label: "Día" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mes" },
];
const PALETTE = ["#14213d", "#d6a649", "#27865d", "#4a7bd0", "#b5483a", "#7a5fb0", "#3f9aa5", "#9aa0a6"];
const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const axis = { fontSize: 11, fill: "#6b7280" } as const;

function Delta({ value }: { value: number | null }) {
  if (value == null) return <span className="stats-delta stats-delta--none">—</span>;
  const tone = Math.abs(value) < 0.5 ? "flat" : value > 0 ? "up" : "down";
  return (
    <span className={`stats-delta stats-delta--${tone}`}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "•"} {Math.abs(value).toFixed(0)}%
    </span>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="stats-card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function StatsExplorer() {
  const query = useQuery({ queryKey: ["stats-explore"], queryFn: statsApi.explore, staleTime: 60_000 });
  const [filters, setFilters] = useState<Filters>({ period: "month", client: "", product: "" });
  const [metric, setMetric] = useState<ExploreMetric>("sales");
  const [granPick, setGranPick] = useState<Granularity | null>(null);
  const data = query.data;

  const view = useMemo(() => {
    if (!data) return null;
    const { range, previous } = periodRange(filters.period, data.to, data.from);
    const gran = granPick ?? defaultGranularity(range);
    const now = totalsFor(data, filters, range);
    const before = previous ? totalsFor(data, filters, previous) : null;
    const evo = series(data, filters, range, gran);
    const prevSeries = previous ? series(data, filters, previous, gran) : [];
    const m = METRICS.find((x) => x.id === metric)!;
    const evolution = evo.map((p, i) => ({
      label: bucketLabel(p.key, gran),
      actual: Math.round(metricOf(p.totals, metric) * 100) / 100,
      anterior: prevSeries[i] ? Math.round(metricOf(prevSeries[i].totals, metric) * 100) / 100 : undefined,
    }));
    const clients = ranking(data, filters, range, "client", metric, 8);
    const products = ranking(data, filters, range, "product", metric === "orders" ? "sales" : metric, 8);
    const margins = ranking(data, filters, range, "product", "margin", 8).filter((x) => x.pct != null);
    const weekday = weekdayPattern(data, filters, range, metric).map((v, i) => ({ day: WEEKDAYS[i], value: Math.round(v * 100) / 100 }));
    const flow = monthlyFlow(data).map((x) => ({ label: bucketLabel(x.key, "month"), Ventas: Math.round(x.sales), Compras: Math.round(x.purchases), Saldo: Math.round(x.balance) }));
    const suppliers = purchasesBySupplier(data, range, 6);
    const clientOptions = [...new Map(data.sales.map((s) => [s.clientId ?? "", s.client])).entries()].filter(([id]) => id).sort((a, b) => a[1].localeCompare(b[1], "es"));
    const productOptions = [...new Map(data.sales.map((s) => [s.productKey, s.product])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
    return { range, gran, now, before, evolution, clients, products, margins, weekday, flow, suppliers, clientOptions, productOptions, m, hasPrevious: Boolean(previous) };
  }, [data, filters, metric, granPick]);

  if (query.isLoading) return <LoadingScreen label="Cargando estadísticas" />;
  if (query.isError || !data || !view)
    return <EmptyState title="No se pudieron cargar las estadísticas" description="Prueba de nuevo en unos segundos. Si eres socio, usa «Semana en directo»." />;
  if (data.sales.length === 0) return <EmptyState title="Todavía no hay datos" description="Aparecerán con los albaranes y facturas emitidas." />;

  const { now, before, m } = view;
  const marginPct = now.marginBase > 0 ? (now.margin / now.marginBase) * 100 : null;
  const kpis: Array<{ id: ExploreMetric; label: string; value: string; delta: number | null }> = [
    { id: "sales", label: "Ventas", value: eur.format(now.sales), delta: before ? deltaPct(now.sales, before.sales) : null },
    { id: "kg", label: "Kilos", value: `${num.format(now.kg)} kg`, delta: before ? deltaPct(now.kg, before.kg) : null },
    { id: "orders", label: "Pedidos", value: String(now.orders), delta: before ? deltaPct(now.orders, before.orders) : null },
    { id: "margin", label: "Margen", value: marginPct == null ? eur.format(now.margin) : `${eur.format(now.margin)} · ${marginPct.toFixed(0)}%`, delta: before ? deltaPct(now.margin, before.margin) : null },
  ];
  const tip = (v: unknown) => m.fmt(Number(v));

  return (
    <div className="stats-explorer">
      <div className="stats-filters">
        <div className="stats-chips" role="group" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" aria-pressed={filters.period === p.id} onClick={() => { setFilters({ ...filters, period: p.id }); setGranPick(null); }}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="stats-selects">
          <select aria-label="Cliente" value={filters.client} onChange={(e) => setFilters({ ...filters, client: e.target.value })}>
            <option value="">Clientes (todos)</option>
            {view.clientOptions.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          <select aria-label="Producto" value={filters.product} onChange={(e) => setFilters({ ...filters, product: e.target.value })}>
            <option value="">Productos (todos)</option>
            {view.productOptions.map(([key, name]) => (
              <option key={key} value={key}>{name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="stats-kpis">
        {kpis.map((k) => (
          <button key={k.id} type="button" className="stats-kpi stats-kpi--btn" aria-pressed={metric === k.id} onClick={() => setMetric(k.id)}>
            <small>{k.label}</small>
            <strong>{k.value}</strong>
            <Delta value={k.delta} />
          </button>
        ))}
      </div>

      <Card title={`${m.label} en el tiempo`}>
        <div className="stats-chips stats-chips--small" role="group" aria-label="Agrupar por">
          {GRANS.map((g) => (
            <button key={g.id} type="button" aria-pressed={view.gran === g.id} onClick={() => setGranPick(g.id)}>{g.label}</button>
          ))}
        </div>
        <div className="stats-chart" style={{ height: 230 }}>
          <ResponsiveContainer>
            <ComposedChart data={view.evolution} margin={{ top: 6, right: 4, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis dataKey="label" tick={axis} interval="preserveStartEnd" minTickGap={18} />
              <YAxis tick={axis} width={52} tickFormatter={(v: number) => (metric === "sales" || metric === "margin" ? `${v}€` : String(v))} />
              <Tooltip formatter={tip} />
              <Bar dataKey="actual" name="Ahora" fill="#14213d" radius={[4, 4, 0, 0]} />
              {view.hasPrevious && <Line dataKey="anterior" name="Periodo anterior" stroke="#d6a649" strokeWidth={2} dot={false} />}
              {view.hasPrevious && <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title={`Top clientes · ${m.label.toLowerCase()}`}>
        {view.clients.length === 0 ? (
          <p className="stats-note">Sin datos en este periodo.</p>
        ) : (
          <div className="stats-chart" style={{ height: 34 * view.clients.length + 20 }}>
            <ResponsiveContainer>
              <BarChart data={view.clients} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={110} tick={axis} interval={0} />
                <Tooltip formatter={tip} />
                <Bar dataKey="value" name={m.label} radius={[0, 4, 4, 0]} fill="#14213d" label={{ position: "right", fontSize: 11, formatter: (v: unknown) => m.fmt(Number(v)) }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="stats-grid-2">
        <Card title="Reparto por producto">
          {view.products.length === 0 ? (
            <p className="stats-note">Sin datos.</p>
          ) : (
            <div className="stats-donut">
              <div className="stats-chart" style={{ height: 170 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={view.products} dataKey="value" nameKey="label" innerRadius={42} outerRadius={78} paddingAngle={2}>
                      {view.products.map((p, i) => (
                        <Cell key={p.key} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={tip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="stats-donut__legend">
                {view.products.map((p, i) => (
                  <li key={p.key}><i style={{ background: PALETTE[i % PALETTE.length] }} />{p.label}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
        <Card title={`Por día de la semana`}>
          <div className="stats-chart" style={{ height: 190 }}>
            <ResponsiveContainer>
              <BarChart data={view.weekday} margin={{ top: 6, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                <XAxis dataKey="day" tick={axis} />
                <YAxis tick={axis} width={44} />
                <Tooltip formatter={tip} />
                <Bar dataKey="value" name={`${m.label} (media)`} fill="#d6a649" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {view.margins.length > 0 && (
        <Card title="Margen por producto (%)">
          <div className="stats-chart" style={{ height: 34 * view.margins.length + 20 }}>
            <ResponsiveContainer>
              <BarChart data={view.margins} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <XAxis type="number" hide domain={[0, "dataMax"]} />
                <YAxis type="category" dataKey="label" width={110} tick={axis} interval={0} />
                <Tooltip formatter={(v) => `${Number(v).toFixed(0)}%`} />
                <Bar dataKey="pct" name="Margen" radius={[0, 4, 4, 0]} fill="#27865d" label={{ position: "right", fontSize: 11, formatter: (v: unknown) => `${Number(v).toFixed(0)}%` }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <Card title="Ventas frente a compras por mes">
        <div className="stats-chart" style={{ height: 220 }}>
          <ResponsiveContainer>
            <ComposedChart data={view.flow} margin={{ top: 6, right: 4, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis dataKey="label" tick={axis} interval="preserveStartEnd" />
              <YAxis tick={axis} width={52} tickFormatter={(v: number) => `${v}€`} />
              <Tooltip formatter={(v) => eur.format(Number(v))} />
              <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Ventas" fill="#14213d" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Compras" fill="#b5483a" radius={[4, 4, 0, 0]} />
              <Line dataKey="Saldo" stroke="#27865d" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="stats-note">Sin IVA. No depende de los filtros de cliente y producto.</p>
      </Card>

      {view.suppliers.length > 0 && (
        <Card title="Compras por proveedor">
          <div className="stats-chart" style={{ height: 34 * view.suppliers.length + 20 }}>
            <ResponsiveContainer>
              <BarChart data={view.suppliers} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={110} tick={axis} interval={0} />
                <Tooltip formatter={(v) => eur.format(Number(v))} />
                <Bar dataKey="value" name="Compras" radius={[0, 4, 4, 0]} fill="#b5483a" label={{ position: "right", fontSize: 11, formatter: (v: unknown) => eur.format(Number(v)) }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}
