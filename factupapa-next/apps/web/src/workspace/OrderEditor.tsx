import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api/client";
import { productsApi } from "../api/services";
import { DELIVERERS, ordersApi, type Deliverer, type Order, type OrderLine, type OrderUnit } from "../api/workspace";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { SelectField } from "../ui/SelectField";
import { useCustomers } from "./hooks";

const QUANTITY = /^\d{1,9}([.,]\d{1,3})?$/;
const validQuantity = (value: string) => QUANTITY.test(value.trim()) && Number(value.replace(",", ".")) > 0;

function errorText(error: unknown): string {
  if (error instanceof ApiError && error.code === "invalid_request") return "No puede quedar por debajo de lo ya hecho. Corrige antes lo hecho.";
  if (error instanceof ApiError && error.code === "conflict") return "Esa línea ya tiene avance (o es la única): corrige antes lo hecho o añade otra línea.";
  return "No se pudo guardar. Inténtalo de nuevo.";
}

function LineEditor({ order, line, canRemove }: { order: Order; line: OrderLine; canRemove: boolean }) {
  const queryClient = useQueryClient();
  const [description, setDescription] = useState(line.description);
  const [quantity, setQuantity] = useState(line.quantityOrdered);
  const [unit, setUnit] = useState<OrderUnit>(line.unit);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["orders"] });
  const save = useMutation({
    mutationFn: () => ordersApi.updateLine(order.id, line.id, { description: description.trim(), quantity: quantity.trim().replace(",", "."), unit }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: () => ordersApi.removeLine(order.id, line.id), onSuccess: refresh });
  const changed = description.trim() !== line.description || quantity.trim().replace(",", ".") !== line.quantityOrdered || unit !== line.unit;
  return (
    <fieldset className="draft-line">
      <legend>{line.description}</legend>
      <Field label="Descripción" value={description} maxLength={200} onChange={(event) => setDescription(event.target.value)} />
      <div className="draft-line__row">
        <Field label="Pedido" inputMode="decimal" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        <SelectField label="Unidad" value={unit} onChange={(event) => setUnit(event.target.value as OrderUnit)}>
          <option value="kg">kg</option>
          <option value="bolsa">bolsas</option>
          <option value="unidad">unidades</option>
        </SelectField>
      </div>
      <p className="form-hint">Hecho hasta ahora: {line.quantityDone}. Para cambiarlo usa «Corregir lo hecho» en la línea.</p>
      <div className="workspace-form__actions">
        <Button type="button" icon={<Save />} busy={save.isPending} disabled={!changed || !validQuantity(quantity) || !description.trim()} onClick={() => save.mutate()}>
          Guardar línea
        </Button>
        {canRemove && (
          <Button type="button" variant="quiet" icon={<Trash2 />} busy={remove.isPending} onClick={() => remove.mutate()}>
            Quitar línea
          </Button>
        )}
      </div>
      {(save.isError || remove.isError) && (
        <p className="action-feedback action-feedback--error" role="alert">
          {errorText(save.error ?? remove.error)}
        </p>
      )}
    </fieldset>
  );
}

/** Corregir un pedido: cliente, fecha, quién reparte, notas, cada línea y añadir líneas nuevas. */
export function OrderEditor({ order, onClose }: { order: Order; onClose: () => void }) {
  const queryClient = useQueryClient();
  const customers = useCustomers();
  const products = useQuery({ queryKey: ["workspace-products"], queryFn: () => productsApi.list({ isActive: true, pageSize: 100 }), staleTime: 60_000 });
  const [contactId, setContactId] = useState(order.contactId);
  const [dueDate, setDueDate] = useState(order.dueDate ?? "");
  const [deliverer, setDeliverer] = useState<Deliverer | "">(order.deliverer ?? "");
  const [notes, setNotes] = useState(order.notes ?? "");
  const [newProductId, setNewProductId] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newQuantity, setNewQuantity] = useState("");
  const [newUnit, setNewUnit] = useState<OrderUnit>("bolsa");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["orders"] });

  const saveHeader = useMutation({
    mutationFn: () => ordersApi.update(order.id, { contactId, dueDate: dueDate || null, deliverer: deliverer || null, notes: notes.trim() || null }),
    onSuccess: refresh,
  });
  const addLine = useMutation({
    mutationFn: () =>
      ordersApi.addLine(order.id, {
        ...(newProductId ? { productId: newProductId } : {}),
        ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
        unit: newUnit,
        quantity: newQuantity.trim().replace(",", "."),
      }),
    onSuccess: async () => {
      setNewProductId("");
      setNewDescription("");
      setNewQuantity("");
      await refresh();
    },
  });
  const customerOptions = customers.data?.items ?? [];
  const hasCurrent = customerOptions.some((customer) => customer.id === order.contactId);

  return (
    <section className="detail-card workspace-form order-editor" aria-label={`Editar el pedido de ${order.contactName}`}>
      <div className="section-heading">
        <div>
          <h3>Editar pedido</h3>
          <p className="form-hint">Los cambios se guardan al pulsar cada botón «Guardar».</p>
        </div>
      </div>
      <SelectField label="Cliente" value={contactId} onChange={(event) => setContactId(event.target.value)}>
        {!hasCurrent && <option value={order.contactId}>{order.contactName}</option>}
        {customerOptions.map((customer) => (
          <option key={customer.id} value={customer.id}>
            {customer.tradeName || customer.legalName}
          </option>
        ))}
      </SelectField>
      <Field label="Para cuándo" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
      <SelectField label="Quién lo reparte" value={deliverer} onChange={(event) => setDeliverer(event.target.value as Deliverer | "")}>
        <option value="">Sin asignar</option>
        {DELIVERERS.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </SelectField>
      <Field label="Notas del pedido" value={notes} maxLength={4000} onChange={(event) => setNotes(event.target.value)} />
      <Button type="button" icon={<Save />} busy={saveHeader.isPending} onClick={() => saveHeader.mutate()}>
        Guardar datos del pedido
      </Button>
      {saveHeader.isError && (
        <p className="action-feedback action-feedback--error" role="alert">
          No se pudo guardar. Revisa los datos.
        </p>
      )}

      <h3>Líneas</h3>
      {order.lines.map((line) => (
        <LineEditor key={`${line.id}-${line.quantityOrdered}-${line.description}-${line.unit}`} order={order} line={line} canRemove={order.lines.length > 1 && Number(line.quantityDone) === 0} />
      ))}

      <fieldset className="draft-line">
        <legend>Añadir línea</legend>
        <SelectField
          label="Producto"
          value={newProductId}
          onChange={(event) => {
            const product = products.data?.items.find((item) => item.id === event.target.value);
            setNewProductId(event.target.value);
            if (product?.unit === "kg") setNewUnit("kg");
          }}
        >
          <option value="">Otro (escribir abajo)</option>
          {(products.data?.items ?? []).map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </SelectField>
        {!newProductId && <Field label="Descripción" placeholder="Ej.: Patata pelada 2,5 kg" value={newDescription} onChange={(event) => setNewDescription(event.target.value)} />}
        <div className="draft-line__row">
          <Field label="Cantidad" inputMode="decimal" value={newQuantity} onChange={(event) => setNewQuantity(event.target.value)} />
          <SelectField label="Unidad" value={newUnit} onChange={(event) => setNewUnit(event.target.value as OrderUnit)}>
            <option value="kg">kg</option>
            <option value="bolsa">bolsas</option>
            <option value="unidad">unidades</option>
          </SelectField>
        </div>
        <Button
          type="button"
          icon={<Plus />}
          busy={addLine.isPending}
          disabled={!validQuantity(newQuantity) || (!newProductId && !newDescription.trim())}
          onClick={() => addLine.mutate()}
        >
          Añadir línea
        </Button>
        {addLine.isError && (
          <p className="action-feedback action-feedback--error" role="alert">
            No se pudo añadir la línea.
          </p>
        )}
      </fieldset>
      <Button type="button" variant="quiet" onClick={onClose}>
        Cerrar edición
      </Button>
    </section>
  );
}
