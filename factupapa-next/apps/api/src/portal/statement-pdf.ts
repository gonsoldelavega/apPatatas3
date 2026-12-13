import PDFDocument from "pdfkit";
import { address, date, decimal, drawBrand, issuerContactLine } from "../invoices/pdf.js";

export interface StatementData {
  month: string; // YYYY-MM
  issuer: { name: string; taxId: string | null; address: Record<string, string>; email: string | null; website: string | null };
  customer: { name: string; taxId: string | null };
  invoices: Array<{ label: string; date: string; dueDate: string | null; total: string; pending: string }>;
  notes: Array<{ label: string; date: string; total: string; state: string }>;
  /** Saldo pendiente total de todas las facturas emitidas (no solo del mes). */
  balance: { pending: string; overdue: string };
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const monthTitle = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
const eur = (value: string | number) => `${decimal(String(value), 2, 2)} EUR`;

/** Extracto mensual del cliente: facturas y albaranes del mes y el saldo pendiente. */
export async function createStatementPdf(data: StatementData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: "A4", margin: 48, compress: true,
      info: { Title: `Extracto ${data.month}`, Author: data.issuer.name, Creator: "FactuPapa Next", CreationDate: new Date(`${data.month}-01T00:00:00Z`), ModDate: new Date(`${data.month}-01T00:00:00Z`) },
    });
    doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    drawBrand(doc);
    doc.moveTo(48, 105).lineTo(547, 105).lineWidth(1.2).strokeColor("#111111").stroke();
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#000000").text("EXTRACTO", 360, 43, { align: "right", width: 187 });
    doc.font("Helvetica").fontSize(10).text(monthTitle(data.month), 360, 68, { align: "right", width: 187 });

    doc.font("Helvetica-Bold").fontSize(9).text("EMISOR", 48, 120);
    doc.font("Helvetica").fontSize(9).text([data.issuer.name, data.issuer.taxId ?? "", address(data.issuer.address), issuerContactLine(data.issuer)].filter(Boolean).join("\n"), 48, 133, { width: 230 });
    doc.font("Helvetica-Bold").fontSize(9).text("CLIENTE", 320, 120);
    doc.font("Helvetica").fontSize(9).text([data.customer.name, data.customer.taxId ?? ""].filter(Boolean).join("\n"), 320, 133, { width: 227 });

    const ensure = (needed: number) => { if (doc.y + needed > 780) doc.addPage(); };
    const header = (title: string, columns: Array<[string, number, "left" | "right"]>) => {
      ensure(60);
      doc.moveDown(1.2).font("Helvetica-Bold").fontSize(11).text(title, 48);
      const y = doc.y + 4;
      doc.rect(48, y, 499, 16).fill("#EEF1F5").fillColor("#000000").font("Helvetica-Bold").fontSize(8);
      let x = 52;
      for (const [label, width, align] of columns) { doc.text(label, x, y + 4, { width: width - 8, align }); x += width; }
      doc.y = y + 20;
    };
    const row = (columns: Array<[string, number, "left" | "right"]>) => {
      ensure(18);
      const y = doc.y;
      let x = 52;
      doc.font("Helvetica").fontSize(9).fillColor("#000000");
      for (const [value, width, align] of columns) { doc.text(value, x, y, { width: width - 8, align, lineBreak: false }); x += width; }
      doc.y = y + 15;
    };

    doc.y = 215;
    const invoiceCols = (c: Array<string>): Array<[string, number, "left" | "right"]> => [[c[0]!, 130, "left"], [c[1]!, 80, "left"], [c[2]!, 80, "left"], [c[3]!, 105, "right"], [c[4]!, 104, "right"]];
    header("Facturas del mes", invoiceCols(["Factura", "Fecha", "Vence", "Total", "Pendiente"]));
    if (!data.invoices.length) row([["Sin facturas este mes", 499, "left"]]);
    for (const invoice of data.invoices) row(invoiceCols([invoice.label, date(invoice.date), invoice.dueDate ? date(invoice.dueDate) : "—", eur(invoice.total), Number(invoice.pending) > 0.005 ? eur(invoice.pending) : "Pagada"]));
    const billed = data.invoices.reduce((sum, i) => sum + Number(i.total), 0);
    doc.font("Helvetica-Bold").fontSize(9).text(`Total facturado en el mes: ${eur(billed)}`, 48, doc.y + 2, { align: "right", width: 499 });
    doc.y += 14;

    const noteCols = (c: Array<string>): Array<[string, number, "left" | "right"]> => [[c[0]!, 160, "left"], [c[1]!, 100, "left"], [c[2]!, 130, "left"], [c[3]!, 109, "right"]];
    header("Albaranes del mes", noteCols(["Albarán", "Fecha", "Estado", "Total"]));
    if (!data.notes.length) row([["Sin albaranes este mes", 499, "left"]]);
    for (const note of data.notes) row(noteCols([note.label, date(note.date), note.state, eur(note.total)]));

    ensure(90);
    doc.moveDown(1.5);
    const y = doc.y;
    doc.rect(48, y, 499, 52).lineWidth(1).strokeColor("#111111").stroke();
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#000000").text("Saldo pendiente total", 60, y + 10);
    doc.text(eur(data.balance.pending), 300, y + 10, { align: "right", width: 235 });
    doc.font("Helvetica").fontSize(9).text(`De ello, vencido: ${eur(data.balance.overdue)}`, 60, y + 32);
    doc.fontSize(7).fillColor("#555555").text("Importes con IVA incluido. Extracto informativo; no sustituye a las facturas.", 48, y + 62, { width: 499 });
    doc.end();
  });
}
