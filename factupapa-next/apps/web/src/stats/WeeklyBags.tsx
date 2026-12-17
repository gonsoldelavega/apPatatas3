import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { bucketLabel } from "./explore";
import { clientAverages, weeklyVolume, type VolumeUnit, type WeeklyData } from "./weekly";

const num = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
// Colores bien separados para distinguir productos de un mismo cliente (bastón, bravas, panadera…).
const COLORS = ["#2f6fdb", "#e08a1e", "#27865d", "#b5483a", "#7a5fb0", "#3f9aa5", "#c2a21b", "#8a8f98"];
const WEEKS = [8, 12, 26, 52];
/** Número del total de la semana, encima de cada punto de la línea. */
function totalLabel(props: { x?: number | string; y?: number | string; value?: number | string | null }) {
  const value = Number(props.value);
  if (!(value > 0) || props.x == null || props.y == null) return <g />;
  return (
    <text x={Number(props.x)} y={Number(props.y) - 9} textAnchor="middle" fontSize={11} fontWeight={700} fill="#14213d" stroke="#fff" strokeWidth={3} paintOrder="stroke">
      {num.format(value)}
    </text>
  );
}
const axis = { fontSize: 11, fill: "#6b7280" } as const;

/** Consumo semanal de bolsas (o kilos) por cliente, con colores por producto y la línea de la media. */
export function WeeklyBags({ data }: { data: WeeklyData }) {
  const [client, setClient] = useState("");
  const [unit, setUnit] = useState<VolumeUnit>("bags");
  const [weeks, setWeeks] = useState(12);
  const [onlyWithOrders, setOnlyWithOrders] = useState(false);
  const includeEmpty = !onlyWithOrders;
  const label = unit === "bags" ? "bolsas" : "kg";

  const view = useMemo(() => {
    const options = { client, unit, weeks, includeEmpty };
    const weekly = weeklyVolume(data, options, data.to);
    const keyed = weekly.products.map((product, index) => ({ ...product, id: `p${index}`, color: COLORS[index % COLORS.length] }));
    const idOf = new Map(keyed.map((product) => [product.key, product.id]));
    const rows = weekly.bars.map((bar) => {
      const row: Record<string, number | string | boolean> = {
        name: bucketLabel(bar.key, "week") + (bar.current ? "*" : ""),
        total: bar.total,
        average: weekly.average,
        current: bar.current,
      };
      for (const [key, value] of Object.entries(bar.byProduct)) row[idOf.get(key)!] = value;
      return row;
    });
    const clients = clientAverages(data, { unit, weeks, includeEmpty }, data.to);
    return { weekly, keyed, rows, clients };
  }, [data, client, unit, weeks, includeEmpty]);

  const clientName = client ? (view.clients.find((row) => row.clientId === client)?.client ?? "Cliente") : "Todos los clientes";
  const hasData = view.weekly.bars.some((bar) => bar.total > 0);
  const fmt = (value: number) => `${num.format(value)} ${label}`;

  return (
    <section className="stats-card" aria-labelledby="weekly-title">
      <h2 id="weekly-title">Consumo semanal por cliente</h2>
      <div className="stats-selects">
        <select aria-label="Cliente" value={client} onChange={(event) => setClient(event.target.value)}>
          <option value="">Todos los clientes</option>
          {[...view.clients].sort((a, b) => a.client.localeCompare(b.client, "es")).map((row) => (
            <option key={row.clientId} value={row.clientId}>{row.client}</option>
          ))}
        </select>
      </div>
      <div className="stats-chips stats-chips--small" role="group" aria-label="Unidad">
        <button type="button" aria-pressed={unit === "bags"} onClick={() => setUnit("bags")}>Bolsas</button>
        <button type="button" aria-pressed={unit === "kg"} onClick={() => setUnit("kg")}>Kilos</button>
      </div>
      <div className="stats-chips stats-chips--small" role="group" aria-label="Semanas">
        {WEEKS.map((n) => (
          <button key={n} type="button" aria-pressed={weeks === n} onClick={() => setWeeks(n)}>{n} semanas</button>
        ))}
      </div>

      {!hasData ? (
        <p className="stats-note">Sin ventas al peso de {clientName.toLowerCase()} en estas semanas.</p>
      ) : (
        <>
          <p className="stats-weekly-avg">
            <strong>{clientName}</strong>: media de <b>{fmt(view.weekly.average)}</b> por semana
            <small> ({view.weekly.averageWeeks} {view.weekly.averageWeeks === 1 ? "semana" : "semanas"}{includeEmpty ? " desde su primer pedido, contando las vacías" : " con pedido"})</small>
          </p>
          <div className="stats-chart" style={{ height: 290 }}>
            <ResponsiveContainer>
              <ComposedChart data={view.rows} margin={{ top: 22, right: 74, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                <XAxis dataKey="name" tick={axis} interval="preserveStartEnd" minTickGap={14} />
                <YAxis tick={axis} width={44} />
                <Tooltip formatter={(value, name) => [fmt(Number(value)), String(name)]} />
                {view.keyed.map((product) => (
                  <Bar key={product.id} dataKey={product.id} name={product.label} stackId="semana" fill={product.color} isAnimationActive={false} />
                ))}
                <Line dataKey="total" name="Total semana" stroke="#14213d" strokeWidth={2} dot={{ r: 3 }} legendType="none" isAnimationActive={false} label={totalLabel as never} />
                <ReferenceLine
                  y={view.weekly.average}
                  stroke="#b5483a"
                  strokeDasharray="6 4"
                  strokeWidth={2}
                  label={{ value: `Media ${num.format(view.weekly.average)}`, position: "right", fill: "#b5483a", fontSize: 12, fontWeight: 700 }}
                />
                <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="stats-note">Barras por producto, número encima = total de la semana, línea roja = media. «*» = semana en curso (no entra en la media). Solo productos vendidos al peso; las bolsas se calculan con los kilos por bolsa del producto (2,5 kg si no lo indica).</p>
        </>
      )}

      <label className="stats-check">
        <input type="checkbox" checked={onlyWithOrders} onChange={(event) => setOnlyWithOrders(event.target.checked)} /> Media solo de las semanas en que pidió (ignorar las vacías)
      </label>

      {view.clients.length > 0 && (
        <div className="stats-weekly-table" role="table" aria-label="Media semanal por cliente">
          <div role="row" className="stats-weekly-table__head">
            <span role="columnheader">Cliente</span>
            <span role="columnheader">Media/sem.</span>
            <span role="columnheader">Última sem.</span>
          </div>
          {view.clients.slice(0, 15).map((row) => (
            <button key={row.clientId} type="button" role="row" className="stats-weekly-table__row" aria-pressed={client === row.clientId} onClick={() => setClient(row.clientId)}>
              <span role="cell">{row.client}</span>
              <span role="cell"><b>{num.format(row.average)}</b> {label}</span>
              <span role="cell">
                {num.format(row.lastWeek)}
                {row.deltaPct != null && <i className={row.deltaPct >= 0 ? "is-up" : "is-down"}> {row.deltaPct >= 0 ? "▲" : "▼"}{Math.abs(row.deltaPct).toFixed(0)}%</i>}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
