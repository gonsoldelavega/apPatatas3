import { documentPdfFilename, saveBlob } from "../utils/pdf-name";
import { paidInvoiceMessage } from "../invoices/paid-email";
import { useIsPartner } from "../auth/roles";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Eye,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  FileCheck2,
  ReceiptText,
  XCircle,
  Trash2,
  Banknote,
  Download,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  deliveryNotesApi,
  invoicesApi,
  productsApi,
  salesPreferencesApi,
  accountsApi,
  contactsApi,
  gmailApi,
} from "../api/services";
import { ApiError } from "../api/client";
import { Button } from "../ui/Button";
import type { DeliveryNote, Invoice } from "../api/types";
import { PaidStamp } from "../ui/PaidStamp";
import { askCollectorSide, CollectCancelled, collectDeliveryNote, uncollectDeliveryNote } from "../sales/collect-note";
import { EmptyState } from "../ui/EmptyState";
import { LoadingScreen } from "../ui/LoadingScreen";
import { Field } from "../ui/Field";
import { SelectField } from "../ui/SelectField";
import { amountInput, decimalInput, displayTotals, parseDecimalInput,
  annualInvoiceSeries,
  formatDocumentNumber,
  formatMoney,
  formatQuantity,
  formatTaxRate,
  formatUnitPrice,
  todayLocal,
  unitLabel,
} from "../utils/format";
import { bagLabel } from "../utils/packaging";
import { PERIOD_KIND_OPTIONS, type PeriodKind } from "../utils/invoice-period";
import { PaymentReminderButton } from "../invoices/PaymentReminderButton";
import { askConfirm, showNotice } from "../ui/dialogs";
import { BagDetailToggle } from "../sales/BagDetailToggle";
import { ConvertNotesDialog } from "../sales/ConvertNotesDialog";
import { invoiceSentMessage } from "../invoices/send-message";
import { invoiceEmailDraft, mailtoLink } from "../invoices/email-draft";
import { bagDetailEnabled } from "../utils/pdf-preferences";

const statusLabel = (status: string, invoice: boolean) =>
  ({
    draft: "Borrador",
    issued: invoice ? "Emitida" : "Emitido",
    invoiced: "Facturado",
    cancelled: invoice ? "Cancelada" : "Cancelado",
  })[status] ?? status;

export function SalesDetailPage() {
  const { type, id = "" } = useParams();
  const invoice = type === "facturas";
  const navigate = useNavigate();
  const api = invoice ? invoicesApi : deliveryNotesApi;
  const queryClient = useQueryClient();
  const partner = useIsPartner();
  const [newProductId, setNewProductId] = useState(""),
    [newQuantity, setNewQuantity] = useState("1"),
    [newByKg, setNewByKg] = useState(false),
    [newDeliveryDate, setNewDeliveryDate] = useState(todayLocal()),
    [draftIssueDate, setDraftIssueDate] = useState(todayLocal()),
    [draftDueDate, setDraftDueDate] = useState(""),
    [draftPeriodKind, setDraftPeriodKind] = useState<PeriodKind>("single"),
    [draftStartDate, setDraftStartDate] = useState(""),
    [draftEndDate, setDraftEndDate] = useState(""),
    [draftDeliveryDates, setDraftDeliveryDates] = useState<string[]>([]),
    [draftDeliveryInput, setDraftDeliveryInput] = useState(""),
    [draftPaymentTerms, setDraftPaymentTerms] = useState(""),
    [draftGeneralInfo, setDraftGeneralInfo] = useState(""),
    [editingLineId, setEditingLineId] = useState<string | null>(null),
    [editProductId, setEditProductId] = useState(""),
    [editQuantity, setEditQuantity] = useState(""),
    [editUnitPrice, setEditUnitPrice] = useState(""),
    [editDeliveryDate, setEditDeliveryDate] = useState(""),
    [actionMessage, setActionMessage] = useState<string | null>(null),
    [newUnitPrice, setNewUnitPrice] = useState(""),
    [printWithPrices, setPrintWithPrices] = useState(true),
    [printCopies, setPrintCopies] = useState(1),
    [noteIssueDate, setNoteIssueDate] = useState(todayLocal()),
    [noteNotes, setNoteNotes] = useState("");
  const [paymentNote, setPaymentNote] = useState<string | null>(null);
  const [showPayment, setShowPayment] = useState(false),
    [paymentAmount, setPaymentAmount] = useState(""),
    [paymentDate, setPaymentDate] = useState(todayLocal()),
    [paymentMethod, setPaymentMethod] = useState("transfer");
  const documentQuery = useQuery({
    queryKey: [type, id],
    queryFn: () => api.get(id),
  });
  const preferences = useQuery({
    queryKey: ["sales-preferences"],
    queryFn: salesPreferencesApi.get,
    enabled: !invoice,
  });
  // Nombre del cliente para el archivo descargado (en albaranes hay que buscarlo; la factura ya lo trae).
  const noteContactId = !invoice ? (documentQuery.data as DeliveryNote | undefined)?.contactId : undefined;
  const noteContact = useQuery({
    queryKey: ["contact", noteContactId],
    queryFn: () => contactsApi.get(noteContactId!),
    enabled: Boolean(noteContactId),
  });
  const pdfFilename = () => {
    const current = documentQuery.data;
    if (!current) return "documento.pdf";
    const customer = invoice
      ? (current as Invoice).contactLegalName
      : noteContact.data?.tradeName || noteContact.data?.legalName;
    return documentPdfFilename(current.series, current.number, customer);
  };
  const downloadPdf = useMutation({
    mutationFn: () => fetchPdf(),
    onSuccess: (blob) => saveBlob(blob, pdfFilename()),
  });
  const products = useQuery({
    queryKey: ["sales-products"],
    queryFn: () => productsApi.list({ isActive: true, pageSize: 100 }),
  });
  const payments = useQuery({
    queryKey: ["invoice-payments", id],
    queryFn: () => accountsApi.invoicePayments(id),
    enabled: Boolean(invoice) && documentQuery.data?.status === "issued",
  });
  const addPayment = useMutation({
    mutationFn: async () => {
      const ledgerSide = await askCollectorSide(`la factura (${paymentAmount} €)`);
      if (!ledgerSide) throw new CollectCancelled();
      return accountsApi.addInvoicePayment(id, {
      ledgerSide,
      amount: parseDecimalInput(paymentAmount),
      paidAt: `${paymentDate}T12:00:00`,
      method: paymentMethod,
      reference: null,
      notes: null,
      });
    },
    onSuccess: async (payment) => {
      setShowPayment(false); setPaymentAmount("");
      setPaymentNote(paidInvoiceMessage(payment));
      await Promise.all([
        queryClient.invalidateQueries({queryKey:[type,id]}),
        queryClient.invalidateQueries({queryKey:["invoice-payments",id]}),
        queryClient.invalidateQueries({queryKey:["invoices"]}),
      ]);
    },
  });
  useEffect(() => {
    if (!invoice || !documentQuery.data) return;
    const current = documentQuery.data as Invoice;
    setDraftIssueDate(current.issueDate);
    setDraftDueDate(current.dueDate ?? "");
    // Facturas anteriores al selector (sin tipo): con periodo se mostraban como quincenales.
    setDraftPeriodKind(current.periodKind ?? (current.operationStartDate && current.operationEndDate ? "fortnightly" : "single"));
    setDraftStartDate(current.operationStartDate ?? "");
    setDraftEndDate(current.operationEndDate ?? "");
    setDraftDeliveryDates(current.deliveryDates);
    setDraftPaymentTerms(current.paymentTerms ?? "");
    setDraftGeneralInfo(current.generalInformation ?? "");
  }, [documentQuery.data, invoice]);
  useEffect(() => {
    if (invoice || !documentQuery.data) return;
    setNoteIssueDate(documentQuery.data.issueDate);
    setNoteNotes(documentQuery.data.notes ?? "");
  }, [documentQuery.data, invoice]);
  const fetchPdf = () =>
    invoice
      ? invoicesApi.downloadPdf(id)
      : deliveryNotesApi.downloadPdf(id, {
          prices: printWithPrices,
          copies: printCopies,
        });
  // El PDF se prepara de antemano para poder abrir el menú de compartir en el mismo toque (Safari lo exige).
  const emailPdf = useQuery({
    queryKey: ["invoice-pdf-blob", id, bagDetailEnabled(), documentQuery.dataUpdatedAt],
    queryFn: () => fetchPdf(),
    enabled: Boolean(invoice) && documentQuery.data?.status === "issued",
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
  });
  const editLine = useMutation({
    mutationFn: async (input: { action: "add"; productId: string; quantity: string; unitPrice?: string; deliveryDate?: string } | { action: "delete"; lineId: string } | { action: "update"; line: NonNullable<Invoice["lines"]>[number]; quantity: string; unitPrice: string; deliveryDate: string }) => {
      if (input.action === "add" && invoice)
        await invoicesApi.addLine(id, {
          productId: input.productId,
          quantity: input.quantity,
          deliveryDate: input.deliveryDate || null,
        });
      else if (input.action === "add")
        await deliveryNotesApi.addLine(id, {
          productId: input.productId,
          quantity: input.quantity,
          ...(input.unitPrice ? { unitPrice: input.unitPrice.replace(",", ".") } : {}),
        });
      else if (input.action === "delete") await api.deleteLine(id, input.lineId);
      else if (!invoice)
        await deliveryNotesApi.updateLine(id, input.line.id, {
          quantity: input.quantity.replace(",", "."),
          unitPrice: input.unitPrice.replace(",", "."),
        });
      else {
        const selectedProduct = products.data?.items.find((product) => product.id === editProductId);
        await invoicesApi.updateLine(id, input.line.id, {
        productId: editProductId || input.line.productId,
        description: selectedProduct?.name ?? input.line.description,
        quantity: input.quantity.replace(",", "."),
        unit: selectedProduct?.unit ?? input.line.unit,
        unitPrice: input.unitPrice.replace(",", "."),
        taxRate: selectedProduct?.taxRate ?? input.line.taxRate,
        position: input.line.position,
        deliveryDate: input.deliveryDate || null,
      });
      }
    },
    onSuccess: async () => {
      setNewProductId("");
      setNewQuantity("1");
      setNewDeliveryDate(todayLocal());
      setNewUnitPrice("");
      setEditingLineId(null);
      setEditProductId("");
      await queryClient.invalidateQueries({ queryKey: [type, id] });
    },
  });
  const markPaid = useMutation({
    mutationFn: async () => {
      const note = documentQuery.data as DeliveryNote;
      const label = `el albarán ${formatDocumentNumber(note.series, note.number)}`;
      if (note.paidAt) await uncollectDeliveryNote(id, label, queryClient);
      else await collectDeliveryNote(id, label, queryClient);
      await queryClient.invalidateQueries({ queryKey: [type, id] });
    },
  });
  const action = useMutation({
    mutationFn: (name: "issue" | "cancel") => api[name](id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [type, id] }),
  });
  const updateInvoiceDraft = useMutation({
    mutationFn: () =>
      invoicesApi.update(id, {
        issueDate: draftIssueDate,
        dueDate: draftDueDate || null,
        periodKind: draftPeriodKind,
        operationStartDate: draftStartDate || null,
        operationEndDate: draftEndDate || null,
        deliveryDates: draftDeliveryDates,
        paymentTerms: draftPaymentTerms || null,
        generalInformation: draftGeneralInfo || null,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [type, id] }),
  });
  const pdf = useMutation({
    mutationFn: async (target: Window | null) => ({
      blob: await fetchPdf(),
      target,
    }),
    onSuccess: ({ blob, target }) => {
      const url = URL.createObjectURL(blob);
      if (target) target.location.href = url;
      else window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    onError: (_error, target) => target?.close(),
  });
  const shareWhatsApp = useMutation({
      mutationFn: () => fetchPdf(),
      onSuccess: async (b) => {
        const current = documentQuery.data,
          kind = invoice ? "Factura" : "Albarán",
          subject = current?.number
            ? `${kind} ${formatDocumentNumber(current.series, current.number)}`
            : kind,
          filename = pdfFilename(),
          f = new File([b], filename, { type: "application/pdf" });
        if (navigator.canShare?.({ files: [f] })) {
          await navigator.share({
            title: subject,
            text: `${subject} de FactuPapa`,
            files: [f],
          });
          return;
        }
        const u = URL.createObjectURL(b),
          a = document.createElement("a");
        a.href = u;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
        window.location.href = `https://wa.me/?text=${encodeURIComponent(`${subject}. He descargado el PDF para adjuntarlo.`)}`;
      },
    }),
    printPdf = useMutation({
      mutationFn: async (target: Window | null) => ({
        blob: await fetchPdf(),
        target,
      }),
      onSuccess: ({ blob, target }) => {
        const url = URL.createObjectURL(blob);
        if (target) target.location.href = url;
        else window.open(url, "_blank", "noopener,noreferrer");
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      onError: (_error, target) => target?.close(),
    });
  const refreshLists = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [type, id] }),
      queryClient.invalidateQueries({ queryKey: ["delivery-notes"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  const updateNote = useMutation({
    mutationFn: () =>
      deliveryNotesApi.update(id, {
        issueDate: noteIssueDate,
        notes: noteNotes.trim() || null,
      }),
    onSuccess: async () => {
      await refreshLists();
      setActionMessage("Albarán actualizado.");
    },
  });
  const deleteNote = useMutation({
    mutationFn: () => deliveryNotesApi.delete(id),
    onSuccess: async () => {
      await refreshLists();
      navigate("/ventas");
    },
  });
  const deleteMistaken = useMutation({
    mutationFn: () => invoicesApi.deleteMistaken(id),
    onSuccess: async (result) => {
      await refreshLists();
      await showNotice(
        (result.number != null ? `Factura ${result.number} borrada: el número ${result.number} vuelve a estar libre.` : "Borrador borrado.") +
          (result.driveFileId ? " Si ya se había copiado su PDF a Drive, bórralo a mano." : ""),
      );
      navigate("/ventas");
    },
  });
  const issueAndPrint = useMutation({
    mutationFn: async (target: Window | null) => {
      try {
        await deliveryNotesApi.issue(id);
        const blob = await fetchPdf();
        return { blob, target };
      } catch (error) {
        target?.close();
        throw error;
      }
    },
    onSuccess: async ({ blob, target }) => {
      const url = URL.createObjectURL(blob);
      if (target) target.location.href = url;
      else window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      await refreshLists();
    },
  });
  const sendEmail = useMutation({
    mutationFn: () => gmailApi.sendInvoice(id),
    onMutate: () => setActionMessage(null),
    onSuccess: (result) => setActionMessage(invoiceSentMessage(result)),
    onError: (error) => {
      const code = error instanceof ApiError ? error.code : "gmail_send_failed";
      setActionMessage(({
        gmail_not_connected: "Conecta Gmail desde Otros para poder enviar facturas.",
        gmail_recipient_missing: "Este cliente no tiene un correo válido. Añádelo en Clientes y proveedores.",
        gmail_reauthorization_required: "La autorización de Gmail ha caducado. Vuelve a conectarlo desde Otros.",
        gmail_send_failed: "Gmail no pudo enviar la factura. Comprueba que la API de Gmail esté activa e inténtalo de nuevo.",
        conflict: "Sólo se pueden enviar facturas emitidas.",
      } as Record<string, string>)[code] ?? "No se pudo enviar la factura.");
    },
  });
  const [convertOpen, setConvertOpen] = useState(false);
  // Producto nuevo: por defecto se pide por bolsas/envases si los tiene; si no, la cantidad.
  const newProduct = products.data?.items.find((product) => product.id === newProductId);
  const newHasPackaging = Boolean(newProduct?.unitsPerPackage) && newProduct?.packageKind !== "none";
  const newByPackages = newHasPackaging && !newByKg;
  const newTyped = Number(newQuantity.replace(",", "."));
  const newQuantityValue = Number.isFinite(newTyped)
    ? newByPackages
      ? Math.round(newTyped * Number(newProduct!.unitsPerPackage) * 10_000) / 10_000
      : newTyped
    : 0;
  /** «Correo»: abre el menú de compartir con el PDF adjunto; eliges Gmail (o el correo que quieras) y desde qué cuenta se envía. */
  const emailInvoice = () => {
    const current = documentQuery.data as Invoice | undefined;
    const blob = emailPdf.data;
    if (!current) return;
    if (!blob) {
      setActionMessage(emailPdf.isError ? "No se pudo preparar el PDF. Inténtalo de nuevo." : "Preparando el PDF… vuelve a tocar Correo en unos segundos.");
      if (emailPdf.isError) void emailPdf.refetch();
      return;
    }
    setActionMessage(null);
    const draft = invoiceEmailDraft(current);
    const file = new File([blob], draft.filename, { type: "application/pdf" });
    if (draft.to) void navigator.clipboard?.writeText(draft.to).catch(() => undefined);
    const hint = draft.to ? `Destinatario: ${draft.to} (copiado, pégalo en «Para»).` : "Este cliente no tiene correo guardado: escríbelo en «Para».";
    if (navigator.canShare?.({ files: [file] })) {
      navigator
        .share({ title: draft.subject, text: draft.body, files: [file] })
        .then(() => setActionMessage(hint))
        .catch((error: unknown) => {
          if ((error as { name?: string }).name !== "AbortError") setActionMessage("No se pudo abrir el menú de compartir. Usa «Envío directo» o descarga el PDF.");
        });
      return;
    }
    // Sin menú de compartir con archivos (p. ej. ordenador): se descarga el PDF y se abre el correo para adjuntarlo.
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = draft.filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    window.location.href = mailtoLink(draft);
    setActionMessage(`Se ha descargado el PDF: adjúntalo al correo. ${hint}`);
  };
  if (documentQuery.isLoading) return <LoadingScreen />;
  if (!documentQuery.data)
    return (
      <div className="page">
        <EmptyState
          title="Documento no disponible"
          description="No existe o no pertenece a tu empresa."
        />
      </div>
    );
  const item = documentQuery.data;
  const invoiceItem = invoice ? (item as Invoice) : null;
  // Un socio solo puede editar borradores (la API también lo exige).
  const editable = item.status === "draft" || (item.status === "issued" && !partner);
  // Un socio también puede añadir y quitar líneas de una factura emitida (no editar sus datos ni borrarla).
  const linesEditable = editable || (invoice && partner && item.status === "issued");
  const canPrintNote = !invoice && (item.status === "issued" || item.status === "invoiced");
  return (
    <div className="page detail-page sales-detail">
      <header className="detail-header">
        <Link className="icon-button" to="/ventas" aria-label="Volver">
          <ArrowLeft />
        </Link>
        <div className="detail-header__title">
          <p className="eyebrow">{invoice ? "Factura" : "Albarán"}</p>
          <h1>
            {item.number
              ? formatDocumentNumber(item.series, item.number)
              : "Borrador"}
          </h1>
          <span className={`status status--${item.status}`}>
            {statusLabel(item.status, invoice)}
          </span>
        </div>
      </header>
      {!invoice && item.status === "invoiced" && (item as DeliveryNote).invoice ? (
        <Link className="detail-link-card" to={`/ventas/facturas/${(item as DeliveryNote).invoice!.id}`}>
          <ReceiptText aria-hidden="true" />
          <span>
            <strong>
              Incluido en la factura{" "}
              {(item as DeliveryNote).invoice!.number
                ? formatDocumentNumber((item as DeliveryNote).invoice!.series, (item as DeliveryNote).invoice!.number)
                : "(borrador, sin número)"}
            </strong>
            <small>{statusLabel((item as DeliveryNote).invoice!.status, true)} · toca para abrirla</small>
          </span>
        </Link>
      ) : null}
      <section className="detail-card">
        {(invoiceItem
          ? invoiceItem.status === "issued" && invoiceItem.paymentStatus === "paid"
          : Boolean((item as DeliveryNote).paidAt)) && <PaidStamp className="paid-stamp--large" />}
        {item?.createdByName && (
          <p className="field-help">
            <strong>Creado por:</strong> {item.createdByName}
          </p>
        )}
        {invoiceItem && (
          <div className="invoice-facts">
            <p>
              <strong>Cliente:</strong> {invoiceItem.contactLegalName}
            </p>
            <p>
              <strong>Fecha de emisión:</strong> {invoiceItem.issueDate}
            </p>
            <p>
              <strong>Tipo:</strong>{" "}
              {PERIOD_KIND_OPTIONS.find(
                (option) =>
                  option.value ===
                  (invoiceItem.periodKind ?? (invoiceItem.operationStartDate && invoiceItem.operationEndDate ? "fortnightly" : "single")),
              )?.label ?? "Única"}
            </p>
            {invoiceItem.operationStartDate && (
              <p>
                <strong>Periodo:</strong> {invoiceItem.operationStartDate} —{" "}
                {invoiceItem.operationEndDate}
              </p>
            )}
            {invoiceItem.deliveryDates.length > 0 && (
              <p>
                <strong>Entregas:</strong>{" "}
                {invoiceItem.deliveryDates.join(", ")}
              </p>
            )}
            {invoiceItem.dueDate && (
              <p>
                <strong>Vencimiento:</strong> {invoiceItem.dueDate}
              </p>
            )}
            {invoiceItem.paymentTerms && (
              <p>
                <strong>Condiciones:</strong> {invoiceItem.paymentTerms}
              </p>
            )}
            {invoiceItem.generalInformation && (
              <p>
                <strong>Información:</strong> {invoiceItem.generalInformation}
              </p>
            )}
          </div>
        )}
        <h2>Líneas</h2>
        {item.lines?.map((line) => (
          <div className="sales-line" key={line.id}>
            <span>
              <strong>{line.description}</strong>
              <small>
                {formatQuantity(line.quantity)} {unitLabel(line.unit)} ×{" "}
                {formatUnitPrice(line.unitPrice)}
                {invoice ? ` · IVA ${formatTaxRate(line.taxRate)}` : ""}
              </small>
              {line.packageQuantity && line.unitsPerPackage ? (
                <small>{formatQuantity(line.packageQuantity)} {line.packageLabel ?? "envases"} · {formatQuantity(line.unitsPerPackage)} {unitLabel(line.unit)} por envase</small>
              ) : bagLabel(line.quantity, line.unit) ? (
                <small>{bagLabel(line.quantity, line.unit)}</small>
              ) : null}
              {line.deliveryDate && (
                <small>Entrega: {line.deliveryDate.split("-").reverse().join("/")}</small>
              )}
              {!invoice && editingLineId === line.id && (
                <div className="form-grid invoice-line-editor">
                  <Field label="Cantidad" inputMode="decimal" value={editQuantity} onChange={(e) => setEditQuantity(e.target.value)} />
                  <Field label="Precio unitario (€)" inputMode="decimal" value={editUnitPrice} onChange={(e) => setEditUnitPrice(e.target.value)} />
                  <Button variant="secondary" busy={editLine.isPending} disabled={Number(editQuantity.replace(",", ".")) <= 0 || Number(editUnitPrice.replace(",", ".")) < 0 || !editUnitPrice} onClick={() => editLine.mutate({ action: "update", line, quantity: editQuantity, unitPrice: editUnitPrice, deliveryDate: "" })}>Guardar línea</Button>
                </div>
              )}
                {invoice && editingLineId === line.id && (
                <div className="form-grid invoice-line-editor">
                  <SelectField label="Producto" value={editProductId} onChange={(e) => {
                    const product = products.data?.items.find((candidate) => candidate.id === e.target.value);
                    if (product) {
                      setEditUnitPrice(decimalInput(product.salePrice));
                    }
                    setEditProductId(e.target.value);
                  }}>
                    <option value="">Selecciona</option>
                    {products.data?.items.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
                  </SelectField>
                  <Field label="Cantidad" inputMode="decimal" value={editQuantity} onChange={(e) => setEditQuantity(e.target.value)} />
                  <Field label="Precio unitario" inputMode="decimal" value={editUnitPrice} onChange={(e) => setEditUnitPrice(e.target.value)} />
                  <Field label="Fecha de entrega" type="date" value={editDeliveryDate} onChange={(e) => setEditDeliveryDate(e.target.value)} />
                  <Button variant="secondary" busy={editLine.isPending} disabled={Number(editQuantity.replace(",", ".")) <= 0 || Number(editUnitPrice.replace(",", ".")) < 0} onClick={() => editLine.mutate({ action: "update", line, quantity: editQuantity, unitPrice: editUnitPrice, deliveryDate: editDeliveryDate })}>Guardar línea</Button>
                </div>
              )}
            </span>
            <span className="sales-line__amount">
              <strong>{formatMoney(invoice ? line.lineTotal : line.lineSubtotal)}</strong>
              {linesEditable && (
                <>
                {editable && <button type="button" aria-label={`Editar ${line.description}`} onClick={() => {
                  setEditingLineId(line.id);
                  setEditProductId(line.productId ?? "");
                  setEditQuantity(decimalInput(line.quantity));
                  setEditUnitPrice(decimalInput(line.unitPrice));
                  setEditDeliveryDate(line.deliveryDate ?? "");
                }}><Pencil /></button>}
                <button
                  type="button"
                  aria-label={`Eliminar ${line.description}`}
                  onClick={async () => {
                    if (await askConfirm("¿Quitar esta línea?", { danger: true })) editLine.mutate({ action: "delete", lineId: line.id });
                  }}
                >
                  <Trash2 />
                </button>
                </>
              )}
            </span>
          </div>
        ))}
        <div className="sales-totals">
          {invoice && (
            <>
              <div>
                <span>Base imponible</span>
                <strong>{formatMoney(displayTotals(item.lines ?? [], item.subtotal, item.total).base)}</strong>
              </div>
              <div>
                <span>IVA</span>
                <strong>{formatMoney(displayTotals(item.lines ?? [], item.subtotal, item.total).tax)}</strong>
              </div>
            </>
          )}
          <div className="sales-total">
            <span>{invoice ? "Total" : "Total (sin IVA)"}</span>
            <strong>{formatMoney(invoice ? item.total : item.subtotal)}</strong>
          </div>
        </div>
      </section>
      {invoiceItem?.status === "issued" && (
        <section className="detail-card payment-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Cobros</p>
              <h2>{invoiceItem.paymentStatus === "paid" ? "Factura cobrada" : `${formatMoney(invoiceItem.balanceDue ?? invoiceItem.total)} pendientes`}</h2>
              <span className={`payment-state payment-state--${invoiceItem.paymentStatus}`}>
                {({ unpaid: "Pendiente", partial: "Parcial", overdue: "Vencida", paid: "Pagada" } as const)[invoiceItem.paymentStatus ?? "unpaid"]}
              </span>
            </div>
            {!partner && invoiceItem.paymentStatus !== "paid" && (
              <PaymentReminderButton invoice={invoiceItem} />
            )}
            {invoiceItem.paymentStatus !== "paid" && (
              <button className="compact-action" onClick={() => {
                setPaymentAmount(amountInput(invoiceItem.balanceDue ?? invoiceItem.total));
                setShowPayment((value) => !value);
              }}><Banknote /> Registrar cobro</button>
            )}
          </div>
          <div className="payment-progress" aria-label={`Cobrado ${formatMoney(invoiceItem.paidTotal ?? "0")}`}>
            <span style={{width:`${Math.min(100, Number(invoiceItem.paidTotal ?? 0) / Math.max(Number(invoiceItem.total),.01) * 100)}%`}} />
          </div>
          <p><strong>{formatMoney(invoiceItem.paidTotal ?? "0")}</strong> cobrados de {formatMoney(invoiceItem.total)}</p>
          {showPayment && (
            <div className="inline-payment-form">
              <Field label="Importe cobrado" inputMode="decimal" value={paymentAmount} onChange={(e)=>setPaymentAmount(e.target.value)} />
              <Field label="Fecha" type="date" value={paymentDate} onChange={(e)=>setPaymentDate(e.target.value)} />
              <SelectField label="Forma de pago" value={paymentMethod} onChange={(e)=>setPaymentMethod(e.target.value)}>
                <option value="transfer">Transferencia</option><option value="cash">Efectivo</option>
                <option value="card">Tarjeta</option><option value="direct_debit">Domiciliación</option><option value="other">Otra</option>
              </SelectField>
              <Button busy={addPayment.isPending} disabled={!paymentAmount || !(Number(parseDecimalInput(paymentAmount))>0)} onClick={()=>addPayment.mutate()}>
                Guardar cobro
              </Button>
              {addPayment.isError && !(addPayment.error instanceof CollectCancelled) && <p role="alert">No se pudo registrar. Comprueba que el importe no supera lo pendiente.</p>}
            </div>
          )}
          {paymentNote && <p className="action-feedback" role="status">{paymentNote}</p>}
          {!!payments.data?.length && (
            <div className="payment-list">
              {payments.data.map((payment)=><p key={payment.id}><span>{new Date(payment.paidAt).toLocaleDateString("es-ES")} · {payment.method ?? "Sin método"}</span><strong>{formatMoney(payment.amount)}</strong></p>)}
            </div>
          )}
        </section>
      )}
      {linesEditable && (
        <>
          {editable && invoiceItem && (
            <section className="form-card" id="invoice-edit">
              <h2>Datos de la factura</h2>
              <div className="form-grid">
                <Field
                  label="Fecha de emisión"
                  type="date"
                  value={draftIssueDate}
                  onChange={(e) => setDraftIssueDate(e.target.value)}
                />
                <Field
                  label="Fecha de vencimiento"
                  type="date"
                  value={draftDueDate}
                  onChange={(e) => setDraftDueDate(e.target.value)}
                />
              </div>
              <SelectField
                label="Tipo de factura"
                value={draftPeriodKind}
                onChange={(e) => setDraftPeriodKind(e.target.value as PeriodKind)}
              >
                {PERIOD_KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectField>
              <div className="form-grid">
                <Field
                  label="Operaciones desde"
                  type="date"
                  value={draftStartDate}
                  onChange={(e) => setDraftStartDate(e.target.value)}
                />
                <Field
                  label="Operaciones hasta"
                  type="date"
                  value={draftEndDate}
                  onChange={(e) => setDraftEndDate(e.target.value)}
                />
              </div>
              <div className="delivery-date-editor">
                <Field
                  label="Añadir fecha de entrega"
                  type="date"
                  value={draftDeliveryInput}
                  onChange={(e) => setDraftDeliveryInput(e.target.value)}
                />
                <button
                  type="button"
                  className="compact-action"
                  onClick={() => {
                    if (
                      draftDeliveryInput &&
                      !draftDeliveryDates.includes(draftDeliveryInput)
                    ) {
                      setDraftDeliveryDates((x) =>
                        [...x, draftDeliveryInput].sort(),
                      );
                      setDraftDeliveryInput("");
                    }
                  }}
                >
                  <Plus />
                  Añadir
                </button>
              </div>
              <div className="delivery-date-list">
                {draftDeliveryDates.map((date) => (
                  <span key={date}>
                    {date}
                    <button
                      type="button"
                      onClick={() =>
                        setDraftDeliveryDates((dates) =>
                          dates.filter((x) => x !== date),
                        )
                      }
                    >
                      <XCircle />
                    </button>
                  </span>
                ))}
              </div>
              <label className="field">
                <span>Condiciones de pago</span>
                <textarea
                  value={draftPaymentTerms}
                  onChange={(e) => setDraftPaymentTerms(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Información general</span>
                <textarea
                  value={draftGeneralInfo}
                  onChange={(e) => setDraftGeneralInfo(e.target.value)}
                />
              </label>
              <Button
                variant="secondary"
                busy={updateInvoiceDraft.isPending}
                disabled={!draftIssueDate}
                onClick={() => updateInvoiceDraft.mutate()}
              >
                Guardar datos
              </Button>
            </section>
          )}
          {editable && !invoice && (
            <section className="form-card" id="note-edit">
              <h2>Datos del albarán</h2>
              <Field
                label="Fecha"
                type="date"
                value={noteIssueDate}
                onChange={(e) => setNoteIssueDate(e.target.value)}
              />
              <label className="field">
                <span>Notas de entrega (salen impresas)</span>
                <textarea
                  rows={2}
                  value={noteNotes}
                  onChange={(e) => setNoteNotes(e.target.value)}
                />
              </label>
              <Button
                variant="secondary"
                busy={updateNote.isPending}
                disabled={!noteIssueDate}
                onClick={() => updateNote.mutate()}
              >
                Guardar datos
              </Button>
              {updateNote.isError && (
                <p className="action-feedback action-feedback--error" role="alert">
                  No se pudo guardar. Revisa la fecha.
                </p>
              )}
            </section>
          )}
          <section className="form-card draft-line-add">
            <h2>Añadir producto</h2>
            <SelectField label="Producto" value={newProductId} onChange={(e) => setNewProductId(e.target.value)}>
              <option value="">Selecciona</option>
              {products.data?.items.map((product) => <option value={product.id} key={product.id}>{product.name}</option>)}
            </SelectField>
            {newHasPackaging && (
              <div className="segmented segmented--compact" role="group" aria-label="Cómo introducir la cantidad">
                <button type="button" className={!newByKg ? "active" : ""} onClick={() => setNewByKg(false)}>
                  {newProduct?.packageKind === "bag" ? "Por bolsas" : "Por envases"}
                </button>
                <button type="button" className={newByKg ? "active" : ""} onClick={() => setNewByKg(true)}>
                  Por {newProduct?.unit === "kg" ? "kg" : "cantidad"}
                </button>
              </div>
            )}
            <Field
              label={newByPackages ? (newProduct?.packageKind === "bag" ? "Número de bolsas" : "Número de envases") : newProduct?.unit === "kg" ? "Cantidad en kg" : "Cantidad"}
              inputMode="decimal"
              value={newQuantity}
              onChange={(e) => setNewQuantity(e.target.value)}
            />
            {newByPackages && newQuantityValue > 0 && (
              <p className="field-help">Equivale a {formatQuantity(String(newQuantityValue))} {unitLabel(newProduct?.unit ?? "kg")}</p>
            )}
            {!invoice && (
              <Field
                label="Precio unitario (vacío = precio del cliente)"
                inputMode="decimal"
                value={newUnitPrice}
                onChange={(e) => setNewUnitPrice(e.target.value)}
              />
            )}
            {invoice && (
              <Field
                label="Fecha de entrega"
                type="date"
                value={newDeliveryDate}
                onChange={(e) => setNewDeliveryDate(e.target.value)}
              />
            )}
            <Button
              variant="secondary"
              icon={<Plus />}
              busy={editLine.isPending}
              disabled={!newProductId || !(newQuantityValue > 0)}
              onClick={() => editLine.mutate({
                action: "add",
                productId: newProductId,
                quantity: String(newQuantityValue),
                unitPrice: newUnitPrice,
                deliveryDate: newDeliveryDate,
              })}
            >
              Añadir línea
            </Button>
            {editLine.isError && (
              <p className="action-feedback action-feedback--error" role="alert">
                {editLine.error instanceof ApiError && editLine.error.code === "invoice_total_below_paid"
                  ? "El nuevo total no puede quedar por debajo del importe ya cobrado."
                  : editLine.error instanceof ApiError && editLine.error.code === "delivery_note_requires_line"
                    ? "Un albarán emitido debe tener al menos una línea. Para quitarlo del todo, bórralo."
                    : "No se pudo guardar la línea. Revisa cantidad, precio y fecha de entrega."}
              </p>
            )}
          </section>
          {item.status === "draft" && <Button
            icon={<FileCheck2 />}
            busy={action.isPending}
            disabled={!item.lines?.length || editLine.isPending}
            onClick={async () => {
              if (await askConfirm(invoice
                ? "¿Emitir la factura? Podrás seguir añadiendo pedidos durante la quincena."
                : "¿Emitir el albarán?")) action.mutate("issue");
            }}
          >
            Emitir {invoice ? "factura" : "albarán"}
          </Button>}
          {item.status === "draft" && !invoice && (
            <Button
              icon={<Printer />}
              busy={issueAndPrint.isPending}
              disabled={!item.lines?.length || editLine.isPending}
              onClick={() => issueAndPrint.mutate(window.open("", "_blank"))}
            >
              Emitir e imprimir
            </Button>
          )}
        </>
      )}
      {!invoice && (
        <section className="detail-card invoice-action-card" aria-labelledby="note-actions-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Imprimir</p>
              <h2 id="note-actions-title">Albarán para entregar</h2>
            </div>
          </div>
          <BagDetailToggle />
          <div className="print-options">
            <div role="group" aria-label="Contenido del albarán" className="segmented">
              <button
                type="button"
                aria-pressed={printWithPrices}
                className={printWithPrices ? "active" : ""}
                onClick={() => setPrintWithPrices(true)}
              >
                Con precios
              </button>
              <button
                type="button"
                aria-pressed={!printWithPrices}
                className={!printWithPrices ? "active" : ""}
                onClick={() => setPrintWithPrices(false)}
              >
                Sin precios
              </button>
            </div>
            <div className="stepper" role="group" aria-label="Copias">
              <button
                type="button"
                aria-label="Menos copias"
                disabled={printCopies <= 1}
                onClick={() => setPrintCopies((n) => Math.max(1, n - 1))}
              >
                −
              </button>
              <span>{printCopies} {printCopies === 1 ? "copia" : "copias"}</span>
              <button
                type="button"
                aria-label="Más copias"
                disabled={printCopies >= 3}
                onClick={() => setPrintCopies((n) => Math.min(3, n + 1))}
              >
                +
              </button>
            </div>
          </div>
          <BagDetailToggle />
          <div className="document-actions document-actions--invoice">
            <Button
              icon={<Printer />}
              busy={printPdf.isPending}
              disabled={!canPrintNote}
              onClick={() => printPdf.mutate(window.open("", "_blank"))}
            >
              Imprimir albarán
            </Button>
            <Button
              variant="secondary"
              icon={<Eye />}
              busy={pdf.isPending}
              disabled={!canPrintNote}
              onClick={() => pdf.mutate(window.open("", "_blank"))}
            >
              Ver PDF
            </Button>
            <Button
              variant="secondary"
              icon={<Download />}
              busy={downloadPdf.isPending}
              disabled={!canPrintNote}
              onClick={() => downloadPdf.mutate()}
            >
              Descargar
            </Button>
            <Button
              variant="secondary"
              icon={<MessageCircle />}
              busy={shareWhatsApp.isPending}
              disabled={!canPrintNote}
              onClick={() => shareWhatsApp.mutate()}
            >
              WhatsApp
            </Button>
          </div>
          {item.status === "draft" && (
            <p className="form-hint">Emite el albarán para poder imprimirlo o enviarlo.</p>
          )}
          {item.status === "cancelled" && (
            <p className="form-hint">Un albarán cancelado no se imprime.</p>
          )}
          {item.status === "issued" && (
            <>
              <Button
                variant="secondary"
                busy={markPaid.isPending}
                onClick={() => markPaid.mutate()}
              >
                {(item as DeliveryNote).paidAt ? "Quitar «cobrado»" : "Marcar como cobrado"}
              </Button>
              {(item as DeliveryNote).paidAt && (
                <p className="form-hint">
                  Cobrado{(item as DeliveryNote).paidByName ? ` · lo marcó ${(item as DeliveryNote).paidByName}` : ""}.
                </p>
              )}
              {markPaid.isError && <p role="alert">No se pudo guardar el cobro.</p>}
            </>
          )}
          {item.status === "issued" && (
            <p className="form-hint">Mientras no esté facturado puedes corregir cantidades y precios; el PDF siempre sale con los datos actuales.</p>
          )}
          {actionMessage && <p className="action-feedback" role="status">{actionMessage}</p>}
          {(pdf.isError || printPdf.isError || shareWhatsApp.isError) && (
            <p className="action-feedback action-feedback--error" role="alert">No se pudo preparar el PDF. Inténtalo de nuevo.</p>
          )}
        </section>
      )}
      {invoice && (
        <section className="detail-card invoice-action-card" aria-labelledby="invoice-actions-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Acciones</p>
              <h2 id="invoice-actions-title">Gestionar factura</h2>
            </div>
          </div>
          <div className="document-actions document-actions--invoice">
            <Button
              variant="secondary"
              icon={<MessageCircle />}
              busy={shareWhatsApp.isPending}
              disabled={item.status !== "issued"}
              onClick={() => shareWhatsApp.mutate()}
            >
              WhatsApp
            </Button>
            <Button
              variant="secondary"
              icon={<Mail />}
              disabled={item.status !== "issued"}
              onClick={emailInvoice}
            >
              Correo
            </Button>
            {!partner && (
            <Button
              variant="secondary"
              icon={<Mail />}
              busy={sendEmail.isPending}
              disabled={item.status !== "issued"}
              onClick={async () => {
                const recipient = invoiceItem?.contactEmail;
                const message = recipient
                  ? `¿Enviar ahora la factura desde la app a ${recipient}?`
                  : "Este cliente no tiene correo. ¿Comprobarlo igualmente?";
                if (await askConfirm(message)) sendEmail.mutate();
              }}
            >
              Envío directo
            </Button>
            )}
            <Button
              variant="secondary"
              icon={<Printer />}
              busy={printPdf.isPending}
              disabled={item.status !== "issued"}
              onClick={() => printPdf.mutate(window.open("", "_blank"))}
            >
              Imprimir
            </Button>
            <Button
              variant="secondary"
              icon={<Eye />}
              busy={pdf.isPending}
              disabled={item.status !== "issued"}
              onClick={() => pdf.mutate(window.open("", "_blank"))}
            >
              Ver PDF
            </Button>
            <Button
              variant="secondary"
              icon={<Download />}
              busy={downloadPdf.isPending}
              disabled={item.status !== "issued"}
              onClick={() => downloadPdf.mutate()}
            >
              Descargar
            </Button>
            {(!partner || item.status === "draft") && (
            <Button
              variant="secondary"
              icon={<Pencil />}
              onClick={() => {
                if (editable) {
                  document.getElementById("invoice-edit")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                  return;
                }
                void showNotice("Una factura cancelada no se puede modificar.");
              }}
            >
              Editar
            </Button>
            )}
          </div>
          {item.status === "draft" && (
            <p className="form-hint">Termina de editar y emite la factura para enviarla, imprimirla o ver su PDF.</p>
          )}
          {item.status === "cancelled" && (
            <p className="form-hint">Las acciones de envío y PDF sólo están disponibles en facturas emitidas.</p>
          )}
          {actionMessage && <p className="action-feedback" role="status">{actionMessage}</p>}
          {(pdf.isError || printPdf.isError || shareWhatsApp.isError) && (
            <p className="action-feedback action-feedback--error" role="alert">No se pudo preparar el PDF. Inténtalo de nuevo.</p>
          )}
        </section>
      )}
      {!partner && !invoice && item.status !== "invoiced" && (
        <>
          <Button
            variant="danger"
            icon={<Trash2 />}
            busy={deleteNote.isPending}
            onClick={async () => {
              if (await askConfirm("¿Borrar este albarán? Esta acción no se puede deshacer y su número no se reutiliza.", { danger: true }))
                deleteNote.mutate();
            }}
          >
            Borrar albarán
          </Button>
          {deleteNote.isError && (
            <p className="action-feedback action-feedback--error" role="alert">
              {deleteNote.error instanceof ApiError && deleteNote.error.code === "delivery_note_invoiced"
                ? "Este albarán ya está facturado y no se puede borrar."
                : "No se pudo borrar el albarán."}
            </p>
          )}
        </>
      )}
      {!invoice && item.status === "invoiced" && (
        <p className="form-hint">Albarán facturado: ya no se puede editar ni borrar.</p>
      )}
      {!partner && invoice && (item.status === "draft" || item.status === "issued" || item.status === "cancelled") && (
        <>
          <Button
            variant="danger"
            icon={<Trash2 />}
            busy={deleteMistaken.isPending}
            onClick={async () => {
              if (
                await askConfirm(
                  item.status === "draft"
                    ? "¿Borrar este borrador? Desaparece del todo y, si tenía número reservado, queda libre."
                    : "¿Borrar esta factura por error? Desaparece del todo, su número queda libre y los albaranes que incluía vuelven a estar disponibles. Solo funciona con la última factura de la serie.",
                  { confirmLabel: item.status === "draft" ? "Borrar borrador" : "Borrar factura", danger: true },
                )
              )
                deleteMistaken.mutate();
            }}
          >
            {item.status === "draft" ? "Borrar borrador" : "Borrar por error"}
          </Button>
          {deleteMistaken.isError && (
            <p className="action-feedback action-feedback--error" role="alert">
              {deleteMistaken.error instanceof ApiError && deleteMistaken.error.status === 409
                ? "Solo se puede borrar la última factura de la serie y sin cobros ni documentos asociados."
                : "No se pudo borrar la factura."}
            </p>
          )}
        </>
      )}
      {item.status === "issued" && (
        <>
          {!partner && (
          <Button
            variant="danger"
            icon={<XCircle />}
            busy={action.isPending}
            onClick={async () => {
              if (await askConfirm("¿Cancelar este documento emitido?", { danger: true })) action.mutate("cancel");
            }}
          >
            Cancelar
          </Button>
          )}
          {!invoice && (
            <Button
              variant="secondary"
              icon={<ReceiptText />}
              onClick={() => setConvertOpen(true)}
            >
              Convertir en factura
            </Button>
          )}
          {!invoice && convertOpen && documentQuery.data ? (
            <ConvertNotesDialog
              note={documentQuery.data as DeliveryNote}
              series={annualInvoiceSeries(
                preferences.data?.numberingMode === "live" ? preferences.data.invoicePrefix : "TEST",
              )}
              issueDate={todayLocal()}
              onClose={() => setConvertOpen(false)}
              onCreated={(created) => navigate(`/ventas/facturas/${created.id}`)}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
