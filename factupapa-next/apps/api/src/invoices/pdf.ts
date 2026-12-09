import { documentLabel } from "./document-names.js";
import { bagDetail } from "../sales/bags.js";
import PDFDocument from "pdfkit";
import { BRAND_LOGO_PNG_BASE64 } from "./brand-logo.js";
import { invoiceTypeLabel, showPeriod } from "./period-kind.js";
import type { Invoice } from "./types.js";
export const decimal = (value: string, minimum = 0, maximum = 2) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  return number.toLocaleString("es-ES", {
    minimumFractionDigits: minimum,
    maximumFractionDigits: maximum,
    useGrouping: false,
  });
};
export const money = (value: string) => `${decimal(value, 2, 2)} EUR`;
export const date = (v: string) => v.split("-").reverse().join("/");
export const documentNumber = (series: string, number: number | null) => {
  const annual = series.match(/^(.+)_([0-9]{4})$/u);
  return annual ? `${annual[1]}-${number}/${annual[2]}` : `${series}-${number}`;
};
/** Orden habitual de una dirección postal; el resto de campos, a continuación. */
const ADDRESS_ORDER = ["street", "line1", "line2", "postalCode", "zip", "city", "province", "region", "country"];

/**
 * Dirección en una línea: calle, código postal, población... La base de datos (jsonb) no conserva el orden
 * en que se escribieron las claves, así que se ordena aquí.
 */
export const address = (value: Record<string, string>) => {
  const known = ADDRESS_ORDER.filter((key) => key in value);
  const others = Object.keys(value).filter((key) => !ADDRESS_ORDER.includes(key));
  return [...known, ...others]
    .map((key) => value[key])
    .filter(Boolean)
    .join(", ");
};

/** Línea de contacto del emisor: «correo · web». Vacía si no hay ninguno. */
export const issuerContactLine = (company: { email?: string | null; website?: string | null }): string =>
  [company.email, company.website].filter(Boolean).join(" · ");

/** Sello «PAGADO» translúcido y girado, para facturas y albaranes ya cobrados. */
export const drawPaidStamp = (doc: PDFKit.PDFDocument) => {
  const green = "#1F7A3D";
  doc.save();
  doc.opacity(0.32).translate(300, 430).rotate(-18);
  doc.lineWidth(5).strokeColor(green).roundedRect(-120, -34, 240, 68, 8).stroke();
  doc.fillColor(green).font("Helvetica-Bold").fontSize(48).text("PAGADO", -120, -25, {
    width: 240,
    align: "center",
    lineBreak: false,
  });
  doc.restore();
  doc.fillColor("#000000").opacity(1);
};

let brandLogo: Buffer | undefined;

/** Cabecera de marca de facturas y albaranes: logo y nombre comercial de Origen Patatas. */
export const drawBrand = (doc: PDFKit.PDFDocument) => {
  const navy = "#111A33";
  brandLogo ??= Buffer.from(BRAND_LOGO_PNG_BASE64, "base64");
  doc.image(brandLogo, 48, 34, { width: 62, height: 62 });
  doc
    .fillColor(navy)
    .font("Helvetica-Bold")
    .fontSize(20)
    .text("Origen Patatas", 124, 58, { width: 250 });
  doc.fillColor("#000000");
};
export async function createInvoicePdf(
  invoice: Invoice,
  company: {
    name: string;
    taxId: string | null;
    address: Record<string, string>;
    email?: string | null;
    website?: string | null;
  },
  options: { bags?: boolean } = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      compress: true,
      info: {
        Title: `Factura ${documentNumber(invoice.series, invoice.number)}`,
        Author: company.name,
        Creator: "FactuPapa Next",
        CreationDate: new Date(`${invoice.issueDate}T00:00:00Z`),
        ModDate: new Date(`${invoice.issueDate}T00:00:00Z`),
      },
    });
    doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    drawBrand(doc);
    if (invoice.paymentStatus === "paid" && invoice.status === "issued") drawPaidStamp(doc);
    doc
      .moveTo(48, 105)
      .lineTo(547, 105)
      .lineWidth(1.2)
      .strokeColor("#111111")
      .stroke();
    doc
      .font("Helvetica-Bold")
      .fontSize(22)
      .text("FACTURA", 390, 43, { align: "right", width: 157 });
    doc
      .font("Helvetica")
      .fontSize(10)
      .text(documentNumber(invoice.series, invoice.number), 390, 70, {
        align: "right",
        width: 155,
      })
      .text(date(invoice.issueDate), 390, 84, { align: "right", width: 155 });
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("EMISOR", 48, 124)
      .font("Helvetica")
      .fontSize(10)
      .text(company.name, 48, 140)
      .fontSize(8)
      .text(company.taxId ?? "NIF pendiente", 48, 156)
      .text(address(company.address), 48, 169, { width: 220 });
    const contactLine = issuerContactLine(company);
    if (contactLine) doc.font("Helvetica").fontSize(8).text(contactLine, 48, doc.y + 1, { width: 230 });
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("CLIENTE", 305, 124)
      .font("Helvetica")
      .fontSize(10)
      .text(invoice.contactLegalName, 305, 140)
      .fontSize(8)
      .text(invoice.contactTaxId ?? "NIF pendiente", 305, 156)
      .text(address(invoice.contactAddress), 305, 169, { width: 242 });
    let y = 207;
    const facts = [
      invoiceTypeLabel(invoice),
      showPeriod(invoice) && invoice.operationStartDate
        ? `Periodo: ${date(invoice.operationStartDate)}${invoice.operationEndDate ? ` - ${date(invoice.operationEndDate)}` : ""}`
        : null,
      invoice.deliveryDates?.length
        ? `Entregas: ${invoice.deliveryDates.map(date).join(", ")}`
        : null,
      invoice.dueDate ? `Vencimiento: ${date(invoice.dueDate)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    if (facts) {
      const factsHeight = Math.max(
        42,
        doc.font("Helvetica").fontSize(8).heightOfString(facts, { width: 483 }) + 18,
      );
      doc.rect(48, y, 499, factsHeight).fill("#F5F5F5");
      doc
        .fillColor("#111111")
        .font("Helvetica")
        .fontSize(8)
        .text(facts, 56, y + 9, { width: 483 });
      y += factsHeight + 12;
    }
    doc.rect(48, y, 499, 25).fill("#EEEEEE");
    doc
      .fillColor("#111111")
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("CONCEPTO", 56, y + 8)
      .text("ENTREGA", 224, y + 8)
      .text("CANT.", 288, y + 8)
      .text("PRECIO", 344, y + 8)
      .text("IVA", 418, y + 8)
      .text("TOTAL", 473, y + 8);
    y += 34;
    doc.fillColor("#111111").font("Helvetica");
    for (const line of invoice.lines) {
      if (y > 690) {
        doc.addPage();
        y = 60;
      }
      const detail = options.bags ? bagDetail(line) : null;
      const label = documentLabel(line.description, line.documentName);
      const descriptionHeight = doc.heightOfString(label, { width: 158 }) + (detail ? 11 : 0);
      doc
        .fontSize(9)
        .text(label, 56, y, { width: 158 })
        .text(line.deliveryDate ? date(line.deliveryDate) : "-", 224, y, {
          width: 58,
        })
        .text(`${decimal(line.quantity, 0, 2)} ${line.unit}`, 288, y, { width: 51 })
        .text(money(line.unitPrice), 344, y, { width: 67, align: "right" })
        .text(`${decimal(line.taxRate, 0, 2)} %`, 418, y, {
          width: 34,
          align: "right",
        })
        .text(money(line.lineTotal), 458, y, { width: 89, align: "right" });
      if (detail)
        doc
          .fontSize(7.5)
          .fillColor("#555555")
          .text(detail, 56, y + descriptionHeight - 11, { width: 158 })
          .fillColor("#111111");
      y += Math.max(26, descriptionHeight + 4);
      doc
        .moveTo(48, y - 7)
        .lineTo(547, y - 7)
        .strokeColor("#D7D7D7")
        .stroke();
    }
    y = Math.max(y + 20, 500);
    doc
      .fontSize(10)
      .text("Base imponible", 360, y, { width: 100 })
      .text(money(invoice.subtotal), 460, y, { width: 87, align: "right" });
    doc
      .text("Impuestos", 360, y + 22, { width: 100 })
      .text(money(invoice.taxTotal), 460, y + 22, {
        width: 87,
        align: "right",
      });
    doc
      .rect(350, y + 48, 197, 38)
      .lineWidth(1.2)
      .strokeColor("#111111")
      .stroke();
    doc
      .fillColor("#111111")
      .font("Helvetica-Bold")
      .fontSize(13)
      .text("TOTAL", 362, y + 61)
      .text(money(invoice.total), 440, y + 61, { width: 95, align: "right" });
    let infoY = y + 105;
    if (invoice.generalInformation) {
      doc
        .fillColor("#111111")
        .font("Helvetica")
        .fontSize(9)
        .text(invoice.generalInformation, 48, infoY, { width: 499 });
      infoY +=
        doc.heightOfString(invoice.generalInformation, { width: 499 }) + 12;
    }
    if (invoice.paymentTerms) {
      const paymentHeight =
        doc.font("Helvetica").fontSize(8).heightOfString(invoice.paymentTerms, {
          width: 499,
        }) + 24;
      if (infoY + paymentHeight > 748) {
        doc.addPage();
        infoY = 60;
      }
      doc
        .fillColor("#111111")
        .font("Helvetica-Bold")
        .fontSize(8)
        .text("CONDICIONES DE PAGO", 48, infoY, { width: 499 })
        .font("Helvetica")
        .text(invoice.paymentTerms, 48, infoY + 13, {
          width: 499,
        });
    }
    doc
      .fillColor("#555555")
      .font("Helvetica")
      .fontSize(8)
      .text(
        "Factura generada por FactuPapa. Conserve este documento junto con sus registros contables.",
        48,
        770,
        { align: "center", width: 499 },
      );
    doc.end();
  });
}
