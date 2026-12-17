import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { portalAdminApi, type PortalAccount } from "../api/portalAdmin";
import { askConfirm } from "../ui/dialogs";
import { useToast } from "../ui/ToastProvider";

/** Dirección corta para clientes; en local o pruebas se usa la del propio navegador. */
const PORTAL_PUBLIC_ORIGIN = "https://pedidos.origenpatatas.com";
function portalOrigin(): string {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" ? window.location.origin : PORTAL_PUBLIC_ORIGIN;
}

/** Acceso del cliente al portal de pedidos (solo maestro). La contraseña solo se ve al crearla o restablecerla. */
export function PortalAccessCard({ contactId, contactName }: { contactId: string; contactName: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [revealed, setRevealed] = useState<PortalAccount | null>(null);
  const [cutoff, setCutoff] = useState<string | null>(null);
  const [minOrder, setMinOrder] = useState<string | null>(null);
  const account = useQuery({ queryKey: ["portalAdmin", "account", contactId], queryFn: () => portalAdminApi.account(contactId) });
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof portalAdminApi.saveAccount>[1]) => portalAdminApi.saveAccount(contactId, patch),
    onSuccess: async (result) => {
      if (result.password) setRevealed(result);
      await queryClient.invalidateQueries({ queryKey: ["portalAdmin", "account", contactId] });
    },
    onError: () => toast.show("No se pudo guardar."),
  });
  const current = account.data?.account ?? null;
  const link = `${portalOrigin()}/pedir`;
  const message = revealed
    ? `Hola ${contactName}, ya puedes hacer tus pedidos desde aquí:\n${link}\nUsuario: ${revealed.username}\nContraseña: ${revealed.password}\nGuárdala en un lugar seguro.`
    : "";
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.show("Copiado."); } catch { toast.show("No se pudo copiar. Selecciónalo a mano."); }
  };
  return (
    <section className="detail-card portal-access" aria-labelledby="portal-access-title">
      <p className="eyebrow">Pedidos online</p>
      <h2 id="portal-access-title">Acceso al portal de pedidos</h2>
      {account.isLoading && <p className="form-hint">Cargando…</p>}
      {!account.isLoading && !current && (
        <>
          <p className="form-hint">El cliente verá sus productos con SUS precios (los de «Precios para este contacto») y podrá enviar pedidos que tú confirmas.</p>
          <button type="button" className="compact-action" disabled={save.isPending} onClick={() => save.mutate({})}>Activar pedidos online</button>
        </>
      )}
      {current && (
        <>
          <dl className="portal-access__facts">
            <div><dt>Usuario</dt><dd>{current.username}</dd></div>
            <div><dt>Estado</dt><dd>{current.isActive ? "Activo" : "Desactivado"}</dd></div>
            <div><dt>Último acceso</dt><dd>{current.lastLoginAt ? new Date(current.lastLoginAt).toLocaleString("es-ES") : "Nunca"}</dd></div>
          </dl>
          <label className="portal-access__cutoff">Hora límite para pedir para mañana
            <input type="time" value={cutoff ?? current.cutoffTime} onChange={(e) => setCutoff(e.target.value)} />
          </label>
          <label className="portal-access__cutoff">Pedido mínimo (€, sin IVA · 0 = sin mínimo)
            <input inputMode="decimal" value={minOrder ?? String(Number(current.minOrder)).replace(".", ",")} onChange={(e) => setMinOrder(e.target.value)} />
          </label>
          <div className="portal-inbox__actions">
            <button type="button" className="compact-action" disabled={save.isPending || minOrder === null || !Number.isFinite(Number(minOrder.replace(",", "."))) || Number(minOrder.replace(",", ".")) < 0} onClick={() => save.mutate({ minOrder: Number((minOrder ?? "0").replace(",", ".")) }, { onSuccess: () => { setMinOrder(null); toast.show("Mínimo guardado."); } })}>Guardar mínimo</button>
            <button type="button" className="compact-action" disabled={save.isPending || cutoff === null || cutoff === current.cutoffTime} onClick={() => save.mutate({ cutoffTime: cutoff ?? current.cutoffTime }, { onSuccess: () => { setCutoff(null); toast.show("Hora límite guardada."); } })}>Guardar hora</button>
            <button type="button" className="compact-action" onClick={async () => {
              if (await askConfirm("¿Generar una contraseña nueva? La anterior dejará de valer y se cerrarán sus sesiones.")) save.mutate({ resetPassword: true });
            }}>Nueva contraseña</button>
            <button type="button" className="compact-action" onClick={() => save.mutate({ isActive: !current.isActive })}>{current.isActive ? "Desactivar" : "Activar"}</button>
            <button type="button" className="compact-action" onClick={() => copy(link)}>Copiar enlace</button>
          </div>
        </>
      )}
      {revealed && (
        <div className="portal-access__secret" role="status">
          <strong>Guarda estos datos ahora: la contraseña no se vuelve a mostrar.</strong>
          <p>Usuario: <code>{revealed.username}</code></p>
          <p>Contraseña: <code>{revealed.password}</code></p>
          <button type="button" className="compact-action" onClick={() => copy(message)}>Copiar mensaje para enviárselo</button>
          <button type="button" className="compact-action" onClick={() => setRevealed(null)}>Ya lo he guardado</button>
        </div>
      )}
    </section>
  );
}
