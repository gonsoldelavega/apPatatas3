# Recuperación ante desastre

## Ensayo automatizado

`npm run recovery:full` solo acepta un `COMPOSE_PROJECT_NAME` que identifique CI, test o recovery, rechaza producción y exige credenciales ficticias. El ensayo:

1. levanta Compose rootless y aplica migraciones;
2. crea empresa, sesión, contactos, productos, albarán y factura ficticios;
3. emite documentos, genera PDF y crea/valida backup;
4. verifica restauración temporal;
5. destruye servicios y volúmenes del proyecto aislado;
6. recrea roles, restaura la copia y ejecuta el migrador;
7. compara empresas, catálogo, documentos, secuencias y auditoría;
8. comprueba autenticación, PDF regenerable, RLS e inmutabilidad;
9. destruye nuevamente y confirma cero servicios y volúmenes.

Un trap realiza limpieza incluso en fallo. El workflow añade checksum incorrecto, dependencias detenidas/recuperadas, dos backups, dos cleanups y análisis de logs sin secretos.

## Procedimiento humano provisional

Declarar incidente, congelar escrituras, identificar la última copia cuyo dump, manifiesto y checksum estén juntos, copiarla a un entorno aislado y ejecutar `restore:verify`. Solo un responsable autorizado puede decidir una restauración real; esta automatización nunca apunta a producción por defecto. Conservar informe, request IDs y cronología, rotar credenciales potencialmente afectadas y validar tenants antes de reabrir.

## Criterio previo a datos reales

No introducir datos reales hasta completar cifrado y copia externa, responsable de guardia, monitorización persistente, prueba de restauración firmada, capacidad y espacio, política legal de retención, TLS y revisión independiente de seguridad.

## Operación automática del VPS (usuario `factupapa`, temporizadores de usuario)

| Qué | Cuándo | Script | Estado |
|---|---|---|---|
| Copia diaria de la base de datos | 03:30 | `backup-daily.sh` | `~/staging/backups/daily/` |
| Copia externa cifrada (R2, rclone crypt) | 04:00 (documentos los domingos) | `backup-offsite.sh` | `~/staging/offsite-status.json` |
| Mantenimiento (pilas de auditoría abandonadas, caché Docker) | 05:10 | `vps-maintenance.sh` | `~/staging/maintenance-status.json` |
| Alertas por Telegram (web, disco, copias, servicios) | cada 5 min | `vps-alerts.sh` | `~/staging/alerts-status.json` |

- Todo se instala en cada despliegue y es opcional: si falla, el despliegue verificado no se cae.
- Las alertas y la copia externa no hacen nada hasta configurarlas una vez en el servidor, con `alerts-setup.sh` / `offsite-setup.sh`. Las claves se escriben por teclado y quedan en `~/.config/factupapa/` (permisos 600); nunca en el repositorio ni en el chat.
- Las alertas solo avisan cuando el estado cambia (problema nuevo o recuperación).
- Restaurar desde R2: `rclone copy offsite:db/<archivo>.dump .` con la configuración de `~/.config/factupapa/rclone.conf`; la frase de cifrado es la que se eligió en `offsite-setup.sh` (guardarla fuera del servidor).
