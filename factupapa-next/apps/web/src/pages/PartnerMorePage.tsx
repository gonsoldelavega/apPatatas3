import { ChristmasSwitch } from "../seasonal/ChristmasSwitch";
import { BarChart3, Calculator, Package, Truck, UsersRound, ListChecks, LogOut, NotebookPen } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../ui/Button";

/** «Más» de los socios: tareas, notas, altas de clientes/productos y salir. */
export function PartnerMorePage() {
  const auth = useAuth();
  return (
    <div className="page workspace-page">
      <header className="page-heading">
        <div>
          <h1>Más</h1>
          <p className="form-hint">
            {auth.user?.displayName} · {auth.user?.email}
          </p>
        </div>
      </header>
      <section className="more-section" aria-label="Accesos">
        <div className="more-quick-grid">
          <Link to="/tareas">
            <ListChecks aria-hidden="true" />
            <strong>Tareas</strong>
            <small>Lo que hay que hacer</small>
          </Link>
          <Link to="/reparto">
            <Truck aria-hidden="true" />
            <strong>Reparto</strong>
            <small>Entregas de hoy</small>
          </Link>
          <Link to="/catalogo/contactos">
            <UsersRound aria-hidden="true" />
            <strong>Clientes</strong>
            <small>Clientes y proveedores</small>
          </Link>
          <Link to="/catalogo/productos">
            <Package aria-hidden="true" />
            <strong>Productos</strong>
            <small>Ver y dar de alta</small>
          </Link>
          <Link to="/notas">
            <NotebookPen aria-hidden="true" />
            <strong>Notas</strong>
            <small>Info de cada bar</small>
          </Link>
          <Link to="/estadisticas">
            <BarChart3 aria-hidden="true" />
            <strong>Estadísticas</strong>
            <small>Cómo vamos por semanas</small>
          </Link>
          <Link to="/calculadora">
            <Calculator aria-hidden="true" />
            <strong>Calculadora</strong>
            <small>Costes y margen por pedido</small>
          </Link>
        </div>
      </section>
      <section className="info-card">
        <div className="info-card__body">
          <h2>Navidad</h2>
          <p>Decoración de fiestas (del 1 de diciembre al 6 de enero).</p>
          <ChristmasSwitch />
        </div>
      </section>
      <Button variant="danger" icon={<LogOut />} onClick={() => void auth.logout()}>
        Salir
      </Button>
    </div>
  );
}
