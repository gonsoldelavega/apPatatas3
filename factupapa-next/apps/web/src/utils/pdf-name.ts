import { formatDocumentNumber } from "./format";

/**
 * Nombre de archivo para descargar una factura o un albarán: «FAC 100-2026 Bar La Esquina.pdf».
 * La barra de «FAC-100/2026» no vale en nombres de archivo, así que se usa un guion.
 */
export function documentPdfFilename(series: string, number: number | null, customer: string | null | undefined): string {
  const label = number === null ? "Borrador" : formatDocumentNumber(series, number).replace("-", " ").replace("/", "-");
  const name = (customer ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return `${label}${name ? ` ${name}` : ""}.pdf`;
}

/** Guarda un PDF en el dispositivo con el nombre indicado. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
