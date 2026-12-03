import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Refrigerator } from "lucide-react";
import { useState } from "react";
import { FRIDGE_LOCATIONS, financeApi, type FridgeLocation } from "../api/services";
import type { StockItem } from "../api/types";
import { Button } from "../ui/Button";
import { formatQuantity } from "../utils/format";

/** Texto del stock en nevera: «12 bolsas · 30 kg» o «30 kg». */
export function fridgeLabel(item: Pick<StockItem, "fridgeQuantity" | "unitsPerPackage" | "packageLabel" | "unit">): string {
  const kg = Number(item.fridgeQuantity ?? 0);
  const per = Number(item.unitsPerPackage ?? 0);
  if (per > 0) {
    const bags = Math.round((kg / per) * 100) / 100;
    return `${formatQuantity(String(bags))} bolsas · ${formatQuantity(String(kg))} ${item.unit}`;
  }
  return `${formatQuantity(String(kg))} ${item.unit}`;
}

/** Una línea «En nevera» con su editor (bolsas o kg ya preparados para entregar). */
export function FridgeRow({ item }: { item: StockItem }) {
  const queryClient = useQueryClient();
  const per = Number(item.unitsPerPackage ?? 0);
  const hasBags = per > 0;
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<"bags" | "kg">(hasBags ? "bags" : "kg");
  const [value, setValue] = useState("");
  const [location, setLocation] = useState<FridgeLocation>("local");
  const quantityAt = (where: FridgeLocation) => (where === "garage" ? item.fridgeGarageQuantity : item.fridgeLocalQuantity);

  const save = useMutation({
    mutationFn: () => {
      const amount = Number(value.replace(",", ".") || "0");
      const kg = mode === "bags" ? amount * per : amount;
      return financeApi.setFridgeStock({ productId: item.productId, quantity: String(Math.round(kg * 10_000) / 10_000), location });
    },
    onSuccess: async () => {
      setEditing(false);
      await queryClient.invalidateQueries({ queryKey: ["stock"] });
    },
  });
  const valid = value.trim() !== "" && Number(value.replace(",", ".")) >= 0;
  const counted = item.fridgeQuantity != null;

  return (
    <div className="fridge-row">
      <div className="fridge-row__line">
        <Refrigerator aria-hidden="true" />
        <span>
          <small>{item.name}</small>
          <strong>{counted ? fridgeLabel(item) : "Sin contar"}</strong>
          {counted && (
            <small>
              Local {fridgeLabel({ ...item, fridgeQuantity: item.fridgeLocalQuantity ?? "0" })} · Garaje{" "}
              {fridgeLabel({ ...item, fridgeQuantity: item.fridgeGarageQuantity ?? "0" })}
            </small>
          )}
        </span>
        {!editing && (
          <button
            type="button"
            className="compact-action"
            onClick={() => {
              const current = quantityAt(location);
              setValue(current != null ? String(hasBags ? Math.round((Number(current) / per) * 100) / 100 : Number(current)) : "");
              setEditing(true);
            }}
          >
            {counted ? "Cambiar" : "Contar"}
          </button>
        )}
      </div>
      {editing && (
        <form
          className="fridge-row__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) save.mutate();
          }}
        >
          <div className="fridge-row__mode" role="group" aria-label="Qué nevera">
            {FRIDGE_LOCATIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={location === option.value}
                onClick={() => {
                  setLocation(option.value);
                  const current = quantityAt(option.value);
                  setValue(current != null ? String(hasBags ? Math.round((Number(current) / per) * 100) / 100 : Number(current)) : "");
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
          {hasBags && (
            <div className="fridge-row__mode" role="group" aria-label="Unidad">
              <button type="button" aria-pressed={mode === "bags"} onClick={() => setMode("bags")}>
                Bolsas
              </button>
              <button type="button" aria-pressed={mode === "kg"} onClick={() => setMode("kg")}>
                Kg
              </button>
            </div>
          )}
          <input
            inputMode="decimal"
            aria-label={mode === "bags" ? "Bolsas en la nevera" : "Kilos en la nevera"}
            placeholder={mode === "bags" ? "Bolsas" : "Kg"}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          <Button type="submit" busy={save.isPending} disabled={!valid}>
            Guardar
          </Button>
          <button type="button" className="fridge-row__cancel" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </form>
      )}
      {save.isError && (
        <p className="action-feedback action-feedback--error" role="alert">
          No se pudo guardar el stock en nevera.
        </p>
      )}
    </div>
  );
}
