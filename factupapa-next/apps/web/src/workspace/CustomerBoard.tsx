import { useQuery } from "@tanstack/react-query";
import { PencilLine } from "lucide-react";
import { Link } from "react-router-dom";
import { contactsApi } from "../api/services";

/** Pizarra del inicio: qué suele pedir cada cliente (producto, grosor, con o sin piel…). Se edita en la ficha del cliente. */
export function CustomerBoard() {
  const customers = useQuery({
    queryKey: ["customer-board"],
    queryFn: () => contactsApi.list({ type: "customer", isActive: true, pageSize: 100 }),
  });
  if (customers.isError) return null;
  const items = customers.data?.items ?? [];
  const withOrder = items
    .filter((contact) => contact.usualOrder?.trim())
    .sort((a, b) => (a.tradeName || a.legalName).localeCompare(b.tradeName || b.legalName, "es"));
  const missing = items.filter((contact) => !contact.usualOrder?.trim()).length;
  if (customers.isLoading) return null;
  return (
    <section className="dashboard-section workspace-block customer-board" aria-labelledby="dash-board-title">
      <div className="dashboard-section__heading">
        <h2 id="dash-board-title">
          <PencilLine aria-hidden="true" /> Pizarra: qué pide cada cliente
        </h2>
      </div>
      {withOrder.length === 0 ? (
        <p className="customer-board__empty">Aún no hay nada apuntado. Abre un cliente, «Editar», y escribe qué suele pedir.</p>
      ) : (
        <ul className="customer-board__list">
          {withOrder.map((contact) => (
            <li key={contact.id}>
              <Link to={`/contactos/${contact.id}/editar`}>
                <b>{contact.tradeName || contact.legalName}</b>
                <span>{contact.usualOrder}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {missing > 0 && withOrder.length > 0 && <p className="customer-board__more">{missing} clientes sin apuntar (se escribe en su ficha).</p>}
    </section>
  );
}
