/** Sello inclinado «PAGADO» para tarjetas y detalle de facturas y albaranes cobrados. */
export function PaidStamp({ className = "" }: { className?: string }) {
  return (
    <span className={`paid-stamp ${className}`.trim()} role="img" aria-label="Pagado">
      PAGADO
    </span>
  );
}
