import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryNote } from "../src/api/types";

const list = vi.fn();
const fromDeliveryNotes = vi.fn();
vi.mock("../src/api/services", () => ({
  deliveryNotesApi: { list: (...args: unknown[]) => list(...args) },
  invoicesApi: { fromDeliveryNotes: (...args: unknown[]) => fromDeliveryNotes(...args) },
}));

import { ConvertNotesDialog } from "../src/sales/ConvertNotesDialog";

const note = (id: string, number: number, issueDate: string, subtotal: string): DeliveryNote => ({
  id,
  contactId: "cliente-1",
  number,
  series: "ALB_2026",
  issueDate,
  status: "issued",
  notes: null,
  subtotal,
  taxTotal: "0",
  total: subtotal,
});

describe("convertir albaranes en una factura", () => {
  beforeEach(() => {
    list.mockReset();
    fromDeliveryNotes.mockReset();
    list.mockResolvedValue({
      items: [
        note("a", 10, "2026-11-30", "100.00"),
        note("b", 11, "2026-12-02", "50.50"),
        note("c", 12, "2026-12-04", "20.00"),
        note("d", 13, "2026-12-09", "70.00"),
      ],
    });
    fromDeliveryNotes.mockResolvedValue({ id: "factura-1" });
  });

  const open = (onCreated = vi.fn()) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ConvertNotesDialog
          note={note("b", 11, "2026-12-02", "50.50")}
          series="FAC_2026"
          issueDate="2026-12-05"
          onClose={vi.fn()}
          onCreated={onCreated}
        />
      </QueryClientProvider>,
    );
    return onCreated;
  };

  it("marca por defecto los albaranes de la misma semana (aunque crucen de mes) y suma la base", async () => {
    open();
    expect(await screen.findByText("170,50 €")).toBeInTheDocument();
    expect(screen.getByLabelText(/ALB-10\/2026/)).toBeChecked();
    expect(screen.getByLabelText(/ALB-12\/2026/)).toBeChecked();
    expect(screen.getByLabelText(/ALB-13\/2026/)).not.toBeChecked();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ contactId: "cliente-1", status: "issued" }));
  });

  it("crea una sola factura con todos los albaranes elegidos", async () => {
    const user = userEvent.setup();
    const onCreated = open();
    await screen.findByText("170,50 €");
    await user.click(screen.getByLabelText(/ALB-13\/2026/));
    expect(screen.getByText("240,50 €")).toBeInTheDocument();
    await user.click(screen.getByLabelText(/ALB-10\/2026/));
    await user.click(screen.getByRole("button", { name: "Crear factura en borrador" }));
    expect(fromDeliveryNotes).toHaveBeenCalledWith({
      deliveryNoteIds: ["b", "c", "d"],
      series: "FAC_2026",
      issueDate: "2026-12-05",
      periodKind: "weekly", // del 02/12 al 09/12: 7 días
    });
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "factura-1" }));
  });

  it("propone el tipo de factura según los albaranes y deja elegir otro", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("170,50 €");
    // 30/11, 02/12 y 04/12: una semana
    expect(screen.getByLabelText("Tipo de factura")).toHaveValue("weekly");
    await user.click(screen.getByRole("button", { name: "Solo este" }));
    expect(screen.getByLabelText("Tipo de factura")).toHaveValue("single");
    await user.selectOptions(screen.getByLabelText("Tipo de factura"), "monthly");
    await user.click(screen.getByRole("button", { name: "Todos" }));
    expect(screen.getByLabelText("Tipo de factura")).toHaveValue("monthly"); // lo elegido a mano no se pisa
    await user.click(screen.getByRole("button", { name: "Crear factura en borrador" }));
    expect(fromDeliveryNotes).toHaveBeenCalledWith(expect.objectContaining({ periodKind: "monthly" }));
  });
});
