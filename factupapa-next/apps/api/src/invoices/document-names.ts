/**
 * Nombre corto para facturas y albaranes (solo PDF). En la app se sigue viendo
 * el nombre completo. Si el producto tiene `documentName`, manda ese; si no, se
 * abrevian las palabras de corte conocidas ("Agria panadera" -> "Agria PN").
 */
const ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bpanaderas?\b/gi, "PN"],
  [/\bbast[oó]n(?:es)?\b/gi, "BS"],
  [/\bbravas?\b/gi, "BR"],
  [/\bgajos?\b/gi, "GJ"],
];

export function documentLabel(description: string, documentName?: string | null): string {
  const custom = documentName?.trim();
  if (custom) return custom;
  let label = description;
  for (const [pattern, short] of ABBREVIATIONS) label = label.replace(pattern, short);
  return label.replace(/\s{2,}/g, " ").trim();
}
