import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { CostCalculatorPage } from "../src/pages/CostCalculatorPage";

describe("calculadora de costes (pantalla)", () => {
  beforeEach(() => localStorage.clear());

  it("muestra el precio que ofreces y recalcula al tocar + y −", async () => {
    const user = userEvent.setup();
    render(<CostCalculatorPage />);
    const summary = screen.getByRole("region", { name: "Resumen" });
    expect(within(summary).getByText("Lo ofreces a")).toBeInTheDocument();
    expect(within(summary).getByText(/1,45\s€\/kg/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Subir Precio de venta" }));
    expect(within(summary).getByText(/1,46\s€\/kg/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bajar Kilos por semana" }));
    expect(screen.getByLabelText("Kilos por semana")).toHaveValue("197,5");
  });

  it("el transporte es una opción más: desmarcada no cuesta y marcada permite elegir viaje", async () => {
    const user = userEvent.setup();
    render(<CostCalculatorPage />);
    expect(screen.queryByRole("button", { name: "Viaje con coste (ej. Nerja)" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Transporte \/ entrega/ }));
    await user.click(screen.getByRole("button", { name: "Viaje con coste (ej. Nerja)" }));
    expect(screen.getByText("Cada viaje te cuesta")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Transportista" }));
    expect(screen.getByLabelText("Lo que cobra el transportista")).toBeInTheDocument();
  });

  it("permite pedir por bolsas: 80 bolsas de 2,5 kg son 200 kg y + sube una bolsa", async () => {
    const user = userEvent.setup();
    render(<CostCalculatorPage />);
    await user.click(screen.getByRole("button", { name: "Bolsas" }));
    expect(screen.getByLabelText("Bolsas por semana")).toHaveValue("80");
    await user.click(screen.getByRole("button", { name: "Subir Bolsas por semana" }));
    expect(screen.getByLabelText("Bolsas por semana")).toHaveValue("81");
    expect(screen.getByText(/202,5 kg a la semana/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Kilos" }));
    expect(screen.getByLabelText("Kilos por semana")).toHaveValue("202,5");
  });

  it("guarda un presupuesto y lo conserva en este dispositivo", async () => {
    const user = userEvent.setup();
    render(<CostCalculatorPage />);
    await user.click(screen.getByRole("button", { name: "Guardar este presupuesto" }));
    expect(screen.getByText(/200 kg a 1,45\s€\/kg · recogen/)).toBeInTheDocument();
    expect(localStorage.getItem("factupapa-cost-calculator-saved")).toContain("recogen");
  });
});
