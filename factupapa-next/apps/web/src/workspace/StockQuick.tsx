import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Package, Refrigerator } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FRIDGE_LOCATIONS, potatoApi, type FridgeLocation } from "../api/services";
import { Button } from "../ui/Button";
import { formatQuantity } from "../utils/format";

const toNumber = (value: string) => Number(value.replace(",", ".") || "NaN");

/**
 * Stock de patata y stock en nevera, para rellenar en cada tirada o cada compra.
 * - Stock: se cuenta lo que hay hoy (kilos).
 * - Nevera: se suma la tirada (bolsas o kg) o se fija el total de esa variedad.
 */
export function StockQuick() {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: ["potato-overview"], queryFn: potatoApi.overview });
  const items = overview.data?.items ?? [];

  const [levelKg, setLevelKg] = useState("");
  const [productId, setProductId] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"bags" | "kg">("kg");
  const [mode, setMode] = useState<"add" | "set">("add");
  const [location, setLocation] = useState<FridgeLocation>("local");
  const [saved, setSaved] = useState<string | null>(null);
  const [stockOpen, setStockOpen] = useState(false);
  const [detail, setDetail] = useState<"local" | "garage" | "total" | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const levelFormRef = useRef<HTMLFormElement>(null);
  const levelInputRef = useRef<HTMLInputElement>(null);
  const [purchaseKg, setPurchaseKg] = useState("");

  const selected = items.find((item) => item.productId === productId) ?? items[0];
  const perBag = Number(selected?.unitsPerPackage ?? 0);
  const hasBags = perBag > 0;

  useEffect(() => {
    if (!productId && items[0]) setProductId(items[0].productId);
  }, [items, productId]);
  useEffect(() => {
    setUnit(hasBags ? "bags" : "kg");
  }, [hasBags, selected?.productId]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["potato-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["stock"] }),
    ]);
  };
  const saveLevel = useMutation({
    mutationFn: () => potatoApi.setLevel(String(toNumber(levelKg))),
    onSuccess: async () => {
      setLevelKg(""); setStockOpen(false);
      setSaved("Stock guardado");
      await refresh();
    },
  });
  const addPurchase = useMutation({
    mutationFn: () => {
      const current = Number(overview.data?.potatoKg ?? 0);
      const next = Math.round((current + toNumber(purchaseKg)) * 10_000) / 10_000;
      return potatoApi.setLevel(String(next));
    },
    onSuccess: async () => {
      setPurchaseKg(""); setStockOpen(false);
      setSaved("Compra sumada al stock");
      await refresh();
    },
  });
  const saveFridge = useMutation({
    mutationFn: () => {
      const value = toNumber(amount);
      const kg = unit === "bags" ? value * perBag : value;
      return potatoApi.fridge({
        productId: selected!.productId,
        quantity: String(Math.round(kg * 10_000) / 10_000),
        mode,
        location,
      });
    },
    onSuccess: async () => {
      setAmount("");
      const where = location === "garage" ? "del garaje" : "del local";
      setSaved(mode === "add" ? `Tirada sumada a la nevera ${where}` : `Nevera ${where} guardada`);
      await refresh();
    },
  });

  const levelValid = Number.isFinite(toNumber(levelKg)) && toNumber(levelKg) >= 0 && levelKg.trim() !== "";
  const purchaseValid = Number.isFinite(toNumber(purchaseKg)) && toNumber(purchaseKg) > 0 && purchaseKg.trim() !== "";
  const fridgeValid = Boolean(selected) && Number.isFinite(toNumber(amount)) && toNumber(amount) >= 0 && amount.trim() !== "";
  const submit = (action: () => void, valid: boolean) => (event: FormEvent) => {
    event.preventDefault();
    setSaved(null);
    if (valid) action();
  };

  const feedback = (
    <>
      {saved && !saveLevel.isError && !saveFridge.isError && !addPurchase.isError && (
        <p className="action-feedback" role="status">
          {saved}
        </p>
      )}
      {(saveLevel.isError || saveFridge.isError || addPurchase.isError) && (
        <p className="action-feedback action-feedback--error" role="alert">
          No se pudo guardar. Revisa el número.
        </p>
      )}
    </>
  );

  const potatoKg = Number(overview.data?.potatoKg ?? 0);
  return (
    <details className="dashboard-insights stock-fold">
      <summary>
        <span>
          <strong>Stock y nevera</strong>
          {overview.data && (
            <small className={potatoKg < 0 ? "stock-fold__negative" : undefined}>
              {formatQuantity(overview.data.potatoKg)} kg · nevera {formatQuantity(overview.data.fridgeKg)} kg
            </small>
          )}
        </span>
        <ArrowRight aria-hidden="true" />
      </summary>
      <section className="dashboard-section workspace-block stock-quick" aria-labelledby="dash-fridge-title">
        <div className="dashboard-section__heading">
          <h2 id="dash-fridge-title">
            <Refrigerator aria-hidden="true" /> Stock nevera
          </h2>
        </div>
        {overview.isLoading ? (
          <p className="form-hint">Cargando…</p>
        ) : overview.isError ? (
          <p className="form-hint">No se pudo cargar el stock.</p>
        ) : (
          <>
            <div className="stock-quick__figures">
              {(
                [
                  ["local", "Nevera del local", overview.data!.fridgeLocalKg],
                  ["garage", "Nevera del garaje", overview.data!.fridgeGarageKg],
                  ["total", "Total hecho", overview.data!.fridgeKg],
                ] as const
              ).map(([id, label, kg]) => (
                <button
                  key={id}
                  type="button"
                  className="stock-quick__figure"
                  aria-expanded={detail === id}
                  onClick={() => setDetail(detail === id ? null : id)}
                >
                  <small>{label}</small>
                  <strong>{formatQuantity(kg)} kg</strong>
                  <span className="stock-quick__more">{detail === id ? "Ocultar ▲" : "Ver detalle ▼"}</span>
                </button>
              ))}
            </div>
            {detail && (
              <ul className="stock-quick__detail" aria-label="Detalle por variedad">
                {items
                  .map((item) => {
                    const local = Number(item.fridgeLocalQuantity ?? 0);
                    const garage = Number(item.fridgeGarageQuantity ?? 0);
                    const kg = detail === "local" ? local : detail === "garage" ? garage : local + garage;
                    return { item, local, garage, kg };
                  })
                  .filter((row) => row.kg > 0)
                  .sort((a, b) => b.kg - a.kg)
                  .map(({ item, local, garage, kg }) => (
                    <li key={item.productId}>
                      <button
                        type="button"
                        onClick={() => {
                          setProductId(item.productId);
                          if (detail !== "total") setLocation(detail);
                          setMode("set");
                          setUnit("kg");
                          setAmount(String(kg).replace(".", ","));
                          formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                      >
                        <span>
                          <b>{item.name}</b>
                          {detail === "total" && (
                            <small>
                              local {formatQuantity(String(local))} · garaje {formatQuantity(String(garage))}
                            </small>
                          )}
                        </span>
                        <strong>{formatQuantity(String(kg))} kg</strong>
                        <em>Editar</em>
                      </button>
                    </li>
                  ))}
                {items.every((item) => Number(item.fridgeLocalQuantity ?? 0) + Number(item.fridgeGarageQuantity ?? 0) === 0) && (
                  <li className="form-hint">No hay variedades en la nevera.</li>
                )}
              </ul>
            )}
            {items.length > 0 && (
              <form ref={formRef} className="stock-quick__form" onSubmit={submit(() => saveFridge.mutate(), fridgeValid)}>
                <label>
                  <span>Producto</span>
                  <select value={selected?.productId ?? ""} onChange={(event) => setProductId(event.target.value)}>
                    {items.map((item) => (
                      <option key={item.productId} value={item.productId}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="stock-quick__segments" role="group" aria-label="Qué nevera">
                  {FRIDGE_LOCATIONS.map((option) => (
                    <button key={option.value} type="button" aria-pressed={location === option.value} onClick={() => setLocation(option.value)}>
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="stock-quick__segments" role="group" aria-label="Qué se hace">
                  <button type="button" aria-pressed={mode === "add"} onClick={() => setMode("add")}>
                    + Tirada
                  </button>
                  <button type="button" aria-pressed={mode === "set"} onClick={() => setMode("set")}>
                    Poner total
                  </button>
                  {hasBags && (
                    <>
                      <button type="button" aria-pressed={unit === "bags"} onClick={() => setUnit("bags")}>
                        Bolsas
                      </button>
                      <button type="button" aria-pressed={unit === "kg"} onClick={() => setUnit("kg")}>
                        Kg
                      </button>
                    </>
                  )}
                </div>
                <label>
                  <span>
                    {mode === "add" ? "Cantidad de la tirada" : "Total en la nevera"} ({unit === "bags" ? "bolsas" : "kg"})
                    {(location === "garage" ? selected?.fridgeGarageQuantity : selected?.fridgeLocalQuantity) != null && (
                      <> · ahora {formatQuantity((location === "garage" ? selected?.fridgeGarageQuantity : selected?.fridgeLocalQuantity)!)} kg</>
                    )}
                  </span>
                  <input inputMode="decimal" placeholder={unit === "bags" ? "Bolsas" : "Kg"} value={amount} onChange={(event) => setAmount(event.target.value)} />
                </label>
                <Button type="submit" busy={saveFridge.isPending} disabled={!fridgeValid}>
                  {mode === "add" ? "Sumar a la nevera" : "Guardar nevera"}
                </Button>
              </form>
            )}
          </>
        )}
      </section>

      <section className="dashboard-section workspace-block stock-quick" aria-labelledby="dash-stock-title">
        <div className="dashboard-section__heading">
          <h2 id="dash-stock-title">
            <Package aria-hidden="true" /> Stock de patata (total)
          </h2>
        </div>
        {overview.isLoading ? (
          <p className="form-hint">Cargando…</p>
        ) : overview.isError ? (
          <p className="form-hint">No se pudo cargar el stock.</p>
        ) : (
          <>
            <div className="stock-quick__figures">
              <button
                type="button"
                className="stock-quick__figure"
                aria-expanded={stockOpen}
                onClick={() => {
                  if (stockOpen) { setStockOpen(false); return; }
                  setStockOpen(true);
                  setLevelKg(String(Number(overview.data!.potatoKg)).replace(".", ","));
                  window.setTimeout(() => {
                    levelFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                    levelInputRef.current?.select();
                  }, 80);
                }}
              >
                <small>Todas las variedades juntas</small>
                <strong className={Number(overview.data!.potatoKg) < 0 ? "stock-quick__negative" : undefined}>{formatQuantity(overview.data!.potatoKg)} kg</strong>
                <span className="stock-quick__more">{stockOpen ? "Tocar para cerrar ▲" : "Tocar para corregir o sumar compra ✎"}</span>
              </button>
            </div>
            {Number(overview.data!.potatoKg) < 0 && (
              <p className="action-feedback action-feedback--error" role="note">
                Sale en negativo: has vendido más de lo que tienes anotado. Falta apuntar compras o recontar: toca la cifra y pon los kilos reales.
              </p>
            )}
            {stockOpen && (<>
            <form ref={levelFormRef} className="stock-quick__form" onSubmit={submit(() => saveLevel.mutate(), levelValid)}>
              <label>
                <span>Stock real hoy (kg) · al recontar</span>
                <input ref={levelInputRef} inputMode="decimal" placeholder="kg que hay ahora" value={levelKg} onChange={(event) => setLevelKg(event.target.value)} />
              </label>
              <Button type="submit" busy={saveLevel.isPending} disabled={!levelValid}>
                Guardar stock
              </Button>
            </form>
            <form className="stock-quick__form" onSubmit={submit(() => addPurchase.mutate(), purchaseValid)}>
              <label>
                <span>Ha entrado patata (kg) · se suma al stock</span>
                <input inputMode="decimal" placeholder="kg comprados" value={purchaseKg} onChange={(event) => setPurchaseKg(event.target.value)} />
              </label>
              <Button type="submit" busy={addPurchase.isPending} disabled={!purchaseValid}>
                Sumar compra
              </Button>
            </form>
            </>)}
            {feedback}
          </>
        )}
      </section>
    </details>
  );
}
