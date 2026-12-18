# Revisión de seguridad — 18 dic 2026

Alcance: código de `factupapa-next` (API, web, portal de clientes), infraestructura de contenedores y flujo de copias. Sin acceso al servidor (VPS), a GitHub ni a Google: lo que depende de ellos queda como «a comprobar».

## Corregido en esta revisión
| Riesgo | Antes | Ahora |
|---|---|---|
| Fuerza bruta y bloqueo del login | El límite usaba la IP del proxy (la misma para todos): 5 intentos/min compartidos por toda la app. Cualquiera podía bloquear el acceso del dueño, y un login correcto reseteaba el contador de todos. | Tres cubetas: IP real + cuenta (5/min), IP (20/min) y cuenta (50 por 15 min). La IP real sale de `X-Forwarded-For` solo si la conexión viene de la red privada de Docker. |
| Pérdida de datos por borrado | Solo había copia antes de cada despliegue (14 copias, mismo disco): con varios despliegues al día cubrían horas. | Copia diaria verificada (`scripts/backup-daily.sh`, temporizador systemd 03:30, 30 copias, carpeta aparte). |
| Dependencias con avisos altos | `sharp` (procesa imágenes subidas), `zod` y `react-router` con avisos `high`. | Actualizadas; `npm audit --omit=dev` da 0 en API y web. |

## Pendiente (requiere decisión o acceso)
1. **CRÍTICO — Registro Maestro legible por cualquiera.** La hoja `REGISTRO` se lee sin autenticación (enlace público) y su identificador está en un repositorio público. Contiene proveedores, NIF e importes. Hay que restringir el acceso y que el servidor lea con credenciales (Apps Script con token, o cuenta de servicio). Mientras tanto, considerar comprometidos esos datos.
2. **Copias fuera del servidor.** Las copias están en el mismo VPS: no protegen frente a pérdida del servidor, borrado de la cuenta o ransomware. Elegir un destino externo (instantánea del proveedor o almacenamiento de objetos con claves de solo escritura).
3. **Documentos (PDF/imágenes en MinIO) sin copia programada.** El script de copia de objetos existe pero solo corre en la auditoría.
4. **Sin segundo factor** para el dueño y los socios (la contraseña mínima del equipo es de 14 caracteres; la del portal de clientes también es de 14; solo las cuentas ficticias de desarrollo aceptan 6).
5. **El rol de la API puede borrar** (`DELETE`) en las tablas de negocio: el borrado lógico es por convención, no por base de datos. Un fallo de código o una cuenta comprometida podría borrar datos reales. Idea: revocar `DELETE` en facturas, compras, pagos y contactos tras revisar qué rutas borran de verdad (`delivery_notes`, líneas…).
6. **Auditoría del servidor** (`infrastructure/audit-server.sh`): no hay resultado todavía (SSH, cortafuegos, actualizaciones, puertos).
7. **Protección de rama** en GitHub y secretos con alcance mínimo: a comprobar en la configuración del repositorio.

## Ya estaba bien
Cookies `HttpOnly` + `SameSite`, CSP/HSTS/`X-Frame-Options`, RLS forzada por empresa, política de socios cerrada por defecto, puertos internos solo en `127.0.0.1`, direccion corta del portal que solo expone `/pedir` y `/api/portal/*`, bloqueo por cuenta en el portal, límite de tamaño de peticiones, hash de contraseñas, registro de auditoría de accesos.
