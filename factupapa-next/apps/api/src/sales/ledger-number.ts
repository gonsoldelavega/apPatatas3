/** Número tal como se ve en Cuentas: serie anual ALB_2026 + 12 → «12/2026»; otra serie → «SERIE-12». */
export function ledgerNumber(series: string, number: number | null): string {
  const annual = series.match(/^.+_([0-9]{4})$/u);
  return annual ? `${number}/${annual[1]}` : `${series}-${number}`;
}
