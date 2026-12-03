import { Building2, ChevronRight, Plus, Search, Store } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { contactsApi } from "../api/services";
import type { ContactType } from "../api/types";
import { useIsPartner } from "../auth/roles";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/Button";

/** Tarjeta de la lista: enlace para el maestro; los socios solo consultan (sin ficha de edición). */
function CardShell({ className, to, children }: { className: string; to: string | null; children: ReactNode }) {
  return to ? (
    <Link className={className} to={to}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

type Filter = "all" | ContactType | "inactive";
// El orden es el de los botones: por defecto se ven solo los clientes.
const filterLabels: Record<Filter, string> = {
  customer: "Clientes",
  supplier: "Proveedores",
  both: "Ambos",
  all: "Todos",
  inactive: "Inactivos",
};

export function ContactsListPage() {
  const partner = useIsPartner();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("customer");
  const [page, setPage] = useState(1);
  const contacts = useQuery({
    queryKey: ["contacts", search, filter, page],
    queryFn: () =>
      contactsApi.list({
        search: search || undefined,
        type: filter !== "all" && filter !== "inactive" ? filter : undefined,
        isActive: filter === "inactive" ? false : true,
        page,
        pageSize: 20,
      }),
  });
  return (
    <section className="catalog-section" aria-labelledby="contacts-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Directorio</p>
          <h2 id="contacts-title">Contactos</h2>
        </div>
        <Link className="compact-action" to="/contactos/nuevo">
          <Plus />
          Añadir
        </Link>
      </div>
      <label className="search-box">
        <Search aria-hidden="true" />
        <span className="sr-only">Buscar contactos</span>
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Nombre, NIF, email o teléfono"
        />
      </label>
      <div className="filter-row" aria-label="Filtrar contactos">
        {Object.entries(filterLabels).map(([value, label]) => (
          <button
            key={value}
            className={filter === value ? "active" : ""}
            onClick={() => {
              setFilter(value as Filter);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {contacts.isLoading && (
        <div className="card-list" aria-label="Cargando contactos">
          {[1, 2, 3].map((item) => (
            <div className="skeleton-card" key={item} />
          ))}
        </div>
      )}
      {contacts.isError && (
        <div className="inline-error" role="alert">
          No se han podido cargar los contactos.{" "}
          <button onClick={() => void contacts.refetch()}>Reintentar</button>
        </div>
      )}
      {contacts.data?.items.length === 0 && (
        <EmptyState
          title="No hay contactos aquí"
          description={
            search
              ? "Prueba con otra búsqueda o cambia el filtro."
              : "Crea tu primer cliente o proveedor para empezar."
          }
          action={
            <Link className="button button--primary" to="/contactos/nuevo">
              <span>Crear contacto</span>
            </Link>
          }
        />
      )}
      <div className="card-list">
        {contacts.data?.items.map((contact) => (
          <CardShell
            className="entity-card"
            to={partner ? `/contacto/${contact.id}` : `/contactos/${contact.id}`}
            key={contact.id}
          >
            <span className="entity-card__icon">
              {contact.type === "supplier" ? <Store /> : <Building2 />}
            </span>
            <span className="entity-card__body">
              <strong>{contact.tradeName || contact.legalName}</strong>
              <small>
                {contact.taxId ||
                  contact.email ||
                  contact.phone ||
                  "Sin datos adicionales"}
              </small>
              <span
                className={`status ${contact.isActive ? "status--active" : "status--inactive"}`}
              >
                {contact.isActive ? filterLabels[contact.type] : "Inactivo"}
              </span>
            </span>
            <ChevronRight aria-hidden="true" />
          </CardShell>
        ))}
      </div>
      {contacts.data && contacts.data.total > contacts.data.pageSize && (
        <div className="pagination">
          <Button
            variant="secondary"
            disabled={page === 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Anterior
          </Button>
          <span>Página {page}</span>
          <Button
            variant="secondary"
            disabled={page * contacts.data.pageSize >= contacts.data.total}
            onClick={() => setPage((value) => value + 1)}
          >
            Siguiente
          </Button>
        </div>
      )}
    </section>
  );
}
