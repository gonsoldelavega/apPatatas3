import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../src/api/workspace";

const progress = vi.fn();
const reopen = vi.fn();
const update = vi.fn();
const updateLine = vi.fn();
vi.mock("../src/api/workspace", async () => {
  const actual = await vi.importActual<typeof import("../src/api/workspace")>("../src/api/workspace");
  return {
    ...actual,
    ordersApi: {
      ...actual.ordersApi,
      progress: (...args: unknown[]) => progress(...args),
      reopen: (...args: unknown[]) => reopen(...args),
      update: (...args: unknown[]) => update(...args),
      updateLine: (...args: unknown[]) => updateLine(...args),
    },
  };
});
vi.mock("../src/api/services", async () => {
  const actual = await vi.importActual<typeof import("../src/api/services")>("../src/api/services");
  return {
    ...actual,
    productsApi: { ...actual.productsApi, list: async () => ({ items: [], total: 0, page: 1, pageSize: 100 }) },
    contactsApi: { ...actual.contactsApi, list: async () => ({ items: [], total: 0, page: 1, pageSize: 100 }) },
  };
});

import { OrderCard } from "../src/workspace/OrderCard";

const order = (patch: Partial<Order> = {}): Order => ({
  id: "o1",
  contactId: "c1",
  contactName: "Bar Royal",
  dueDate: "2026-12-04",
  notes: null,
  deliverer: "Irene",
  status: "open",
  createdByName: "Demo",
  createdAt: "2026-12-01T09:00:00Z",
  completedAt: null,
  lines: [{ id: "l1", productId: null, description: "Patata pelada 2,5 kg", unit: "bolsa", quantityOrdered: "12", quantityDone: "4", quantityPending: "8" }],
  ...patch,
});

function renderCard(value: Order) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OrderCard order={value} />
    </QueryClientProvider>,
  );
}

describe("corregir un pedido y lo hecho", () => {
  beforeEach(() => {
    progress.mockReset();
    reopen.mockReset();
    update.mockReset();
    updateLine.mockReset();
    progress.mockResolvedValue({});
    reopen.mockResolvedValue({});
    update.mockResolvedValue({});
    updateLine.mockResolvedValue({});
  });

  it("baja lo hecho con un motivo (una bolsa se entregó en otro sitio)", async () => {
    const user = userEvent.setup();
    renderCard(order());
    await user.click(screen.getByRole("button", { name: /Corregir lo hecho/ }));
    await user.type(screen.getByLabelText("Motivo (opcional)"), "Se la llevó otro bar");
    await user.click(screen.getByRole("button", { name: "Quitar 1" }));
    expect(progress).toHaveBeenCalledWith("o1", "l1", { delta: "-1", note: "Se la llevó otro bar" });
  });

  it("pone el total exacto de lo hecho y no deja pasarse de lo pedido", async () => {
    const user = userEvent.setup();
    renderCard(order());
    await user.click(screen.getByRole("button", { name: /Corregir lo hecho/ }));
    const input = screen.getByLabelText(/Hecho en total/);
    await user.clear(input);
    await user.type(input, "13");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "2");
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect(progress).toHaveBeenCalledWith("o1", "l1", { done: "2", note: null });
  });

  it("un pedido ya hecho también se puede editar y uno cancelado se reabre", async () => {
    const user = userEvent.setup();
    renderCard(order({ status: "completed", lines: [{ id: "l1", productId: null, description: "X", unit: "kg", quantityOrdered: "10", quantityDone: "10", quantityPending: "0" }] }));
    expect(screen.getByRole("button", { name: /Editar pedido/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Corregir lo hecho/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Editar pedido/ }));
    expect(screen.getByText("Editar pedido", { selector: "h3" })).toBeInTheDocument();
  });

  it("un pedido cancelado se puede reabrir", async () => {
    const user = userEvent.setup();
    renderCard(order({ status: "cancelled" }));
    expect(screen.queryByRole("button", { name: /Corregir lo hecho/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Reabrir pedido/ }));
    expect(reopen).toHaveBeenCalledWith("o1");
  });
});
