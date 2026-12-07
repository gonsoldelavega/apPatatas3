p="AGENTS.md"; t=open(p).read()
k="La tarjeta enseña «Ventas (facturas + albaranes)» y un desglose «Cómo sale este resultado»."
assert k in t
t=t.replace(k,k+" El gráfico mensual (`monthlySummary`) usa EXACTAMENTE las mismas reglas (albaranes sin IVA, gastos fijos por solape de fechas sin filtrar por `is_active`) y hay un test que exige que Inicio y gráfico coincidan. `summary.notCounted` avisa de borradores (compras, facturas, albaranes) del periodo que NO cuentan hasta confirmarse/emitirse. Los socios ven el resultado de Inicio desde `PARTNER_HISTORY_FROM` (2026-11-01); Gastos y Documentos son solo del maestro.",1)
open(p,"w").write(t)
