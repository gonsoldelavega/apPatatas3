# Factupapa Next — scoped agent policy

This file applies to everything under `factupapa-next/` and supplements the repository root `AGENTS.md`.

## Where Factupapa Next lives (do not get this wrong again)

- Repo `gonsoldelavega/apPatatas3`, branch **`codex/factupapa-claude-fixes`**, folder **`factupapa-next/`**. Nothing else is the source of truth for Next.
- Staging: `https://factupapa-next.46-62-226-95.sslip.io` (private VPS). Deploy = commit on this branch whose message contains `[deploy-staging]`. Proof of deploy: `GET /api/health` -> `version` equals the pushed SHA. `GET /api/ready` reporting `postgresql: incomplete` was observed on 2026-11-02 and is unexplained.
- Any request that just says "Factupapa" means Next. The root PWA (`index.html`, `src/`, `sw.js`, Vercel `ap-patatas3`) is legacy and frozen by the owner's order.
- Before the first edit: `git branch --show-current` must be `codex/factupapa-claude-fixes` and changed files must be under `factupapa-next/`. If a session starts on `main` or `claude/*`, start from `origin/codex/factupapa-claude-fixes` instead.
- Divergence with `codex/factupapa-next-quality-sweep` (to 2026-09-21): **Gestoría (tax forecast) was ported on 2026-11-06** with its two migrations kept byte-identical (`0034_tax_forecasts.sql`, `0035_purchase_tax_deductibility.sql`; this branch's own `0034_delivery_note_editing_and_deletion.sql` coexists because only filenames must be unique). Still NOT ported from that branch: voice assistant, expense-summary helpers, purchase-registry auto-sync on app open, multi-product invoice fixes. Never edit an already-applied migration; add a new one.

## Product identity

`factupapa-next/` is the current React/Vite + API/PostgreSQL rewrite. It is isolated from the legacy/root PWA. Do not modify, deploy, or use the legacy app as evidence for a Factupapa Next task.

The continuity/source branch for current Next work is `codex/factupapa-claude-fixes` unless a newer explicitly documented continuation branch supersedes it.

## Quality execution

For requests to improve, polish, fix, audit-and-fix, or comprehensively review Factupapa Next:

- inspect the actual Next web/API code and private-staging evidence available;
- preserve business correctness over cosmetic preference;
- fix root causes before one-off styling overrides;
- validate mobile ergonomics, accessibility, light/dark behavior, forms, error states, data integrity, and regressions;
- when changes are authorized, do not stop at a wishlist: implement high-confidence P0/P1/P2 findings, validate them, and leave the continuation branch in a reviewable verified state;
- do not create extra approval gates beyond root `AGENTS.md`.

Priority when recommendations conflict:

`security/privacy > business/data correctness > accessibility/usability > product UX > performance/maintainability > visual polish`.

## Purchases and documents

The in-app scanner/camera capture and AI/OCR purchase-reading workflow are **not part of the current product architecture**.

Canonical purchase ingestion:

`Drive/email source -> external agent/organizer -> Google Sheets REGISTRO -> supervised sync into Factupapa Next`.

Rules:

- do not classify an uploaded file into a purchase inside the app;
- do not create purchases automatically from bank receipts, deposits, payment confirmations, issued sales invoices, or arbitrary Gmail attachments;
- manual purchases may attach the original PDF/image as an archive only, without OCR/extraction;
- the original document must remain viewable when attached;
- registry sync must be idempotent and duplicate-safe;
- actual destructive repair of production accounting data remains subject to the root approval gates.

## Invoice numbering

New invoice forms must show the next suggested number from the authoritative server-side sequence and keep it manually editable before issuance.

A manual override must:

- be a positive integer;
- reject duplicates within the same company/series;
- be preserved on the draft;
- advance the server-side sequence when needed so a later automatic invoice cannot reuse it;
- never silently overwrite an issued invoice number.

## Mobile UX

Mobile is the primary interaction target.

- core flows must remain usable around 375–430 CSS px;
- do not autofocus text fields in a way that opens the software keyboard unnecessarily;
- fixed/sticky actions must not hide required fields or controls;
- touch targets must remain comfortably tappable;
- preserve safe-area insets and scroll reachability;
- avoid dense administrative layouts when a progressive/simple flow is possible.

## Staging and deployment

Factupapa Next staging is the private VPS/Tailscale environment documented under `factupapa-next/docs/`. The legacy public Vercel deployment is not proof that Next is deployed.

Control-plane branches used only for staging task/progress JSON must not consume unrelated preview builds or be treated as application source branches.

Never claim a Next deployment is live without evidence from the actual Next staging/target environment.

## Access control (roles)

- Roles: `owner` = the single master user (full access, manages partners); `partner` = a partner ("socio") with restricted access. Up to 3 active partners, managed by the master in the app (Otros → Socios, API `/team/members`). Partner e-mails are data in the database, never in the repository.
- Google sign-in no longer auto-creates a company for any account: only existing accounts or e-mails the master authorised can sign in (`google_account_not_authorized` otherwise). Removing a partner revokes sessions and deactivates the account immediately.
- A partner can see dashboard/alerts/pending items and create invoices and delivery notes, only with data from `PARTNER_HISTORY_FROM` (default `2026-11-01`) onward. Prices, customers, suppliers, products, purchases, expenses, stock, imports, integrations, settings, Gestoría and team management are master-only.
- Enforcement is **server-side and deny-by-default**: `apps/api/src/authz/partner-policy.ts` (pure allowlist) + `authz/guard.ts` (runs before every handler). A new endpoint is automatically forbidden to partners; to open one, add it to the allowlist AND a case in `test/partner-policy.test.ts` and `test/integration/team-access.integration.test.ts`. The web hides screens by role (`auth/roles.ts`, `OwnerOnly`) but that is only convenience, not security.
- Date clamps are validated strictly (ISO `YYYY-MM-DD` only); text comparison of dates must never be trusted for access control.

## Shared workspace (orders, tasks, notes, accounts between the two family groups)

- Backend: `apps/api/src/workspace/` (`orders.ts`, `tasks.ts`, `notes.ts`, `ledger.ts`, pure math in `ledger-math.ts`, routes in `routes.ts`). Tables in `packages/database/0037_shared_workspace.sql` (RLS forced, tenant isolation). Web: pages `Orders/Tasks/Notes/Ledger`, widgets in `apps/web/src/workspace/`.
- Open to the master and to partners (see `authz/partner-policy.ts`), with no date cutoff: they are common team data. The master's own dashboard shows fiscal/billing first and these blocks after; partners see orders and tasks first.
- Orders are checklists that can be ticked **by parts**: each line has `quantity_ordered` and `quantity_done`; progress is recorded as events (who/when) and the order completes itself when every line is done (a negative correction reopens it). Units: `kg`, `bolsa`, `unidad`.
- Accounts: two sides (`side_a`, `side_b`, names editable by the master only), 50/50 split. Expense paid by X → the other side owes half; income collected by X → X owes half to the other; `settlement` = payment between sides. All math in integer cents (`ledger-math.ts`); the odd half-cent is carried, never lost. Balance is cumulative; period filters only change the totals. Only the creator or the master can edit/delete an entry (soft delete + audit event). "Saldar cuentas" records the exact settlement.
- `users` is only readable by its own row (RLS), so records store a name snapshot (`created_by_name`, `done_by_name`...) instead of joining users.
- Gestoría (303/130): every confirmed and non-deleted purchase and every issued sales invoice counts (purchase VAT is deductible unless a different `deductible_rate` is set). Delivery notes (sales without invoice) never count.

## Company details (issuer of invoices and delivery notes)

- `companies` holds `name`, `tax_id`, `address` (jsonb: `street`, `postalCode`, `city`), `email`, `website`. The master edits email, website and address in the app (Otros → Empresa, `PUT /company/profile`); name and NIF are not editable there.
- Each invoice stores a **snapshot** of the issuer (`issuer_legal_name`, `issuer_tax_id`, `issuer_address`). The snapshot is refreshed when a *draft* is issued; issued invoices never change. Email and website are contact data: the PDF reads them live from `companies`.
- jsonb does not keep key order: always print addresses through `address()` in `invoices/pdf.ts` (street, postal code, city).

## Reglas de interfaz (aprendidas en móvil)

- Nunca usar `window.confirm` / `window.prompt` / `window.alert`: el navegador los rotula con la dirección técnica del sitio. Usar `askConfirm` / `askText` / `showNotice` de `apps/web/src/ui/dialogs.tsx`.
- Las animaciones de entrada no pueden dejar `transform` activo al terminar (`animation-fill-mode: both` con keyframes de `transform`): un ancestro con transform convierte `position: fixed` en relativo a ese ancestro y la barra «Total + Revisar factura» queda a mitad de la página, tapando el formulario. Usar `backwards`.
- Los formularios largos necesitan `padding-bottom` ≥ 200 px en móvil para que el final suba por encima de la barra fija y la navegación inferior.

## Permisos de los socios sobre el catálogo

Los socios (`partner`) pueden **dar de alta** clientes, proveedores y productos (`POST /contacts`, `POST /products`) y consultarlos; no pueden editarlos, darlos de baja ni fijar precios especiales por cliente. En la web, sus listas (`/catalogo/*`) no enlazan a las ffichas de edición.

## Stock compartido de patata

Todo producto activo **en kg** cuyo nombre contenga «patata», «patatas» o «agria» (sin distinguir mayúsculas) comparte UNA sola existencia de kilos: compras confirmadas − ventas (facturas y albaranes) ± ajustes ± merma de producción, sumadas sobre todo el grupo (incluidos los productos dados de baja, para no perder movimientos). Cada variante muestra esos mismos kilos. Está en `stockCtes` (`apps/api/src/finance/service.ts`); `/stock` devuelve `sharedStock` y los totales (`stockKg`, venta posible, web `utils/stock-totals.ts`) cuentan el grupo una sola vez. No se aplica merma a las ventas: 1 kg vendido descuenta 1 kg.

## Stock en nevera

Tabla `fridge_stock` (migración 0042): recuento por producto de lo ya preparado para entregar (bolsas o kg), con `counted_at`. El valor vigente es el recuento menos las ventas emitidas después (facturas manuales y albaranes). La nevera es un subconjunto de la patata general: no cambia el total, solo reparte entre «en nevera» y «por preparar». API: `POST /stock/fridge` (solo maestro); `/stock` devuelve `fridgeQuantity`, `fridgeCountedAt`, `packageLabel`, `unitsPerPackage`. Pantalla Stock: una sola tarjeta «Patata (stock general)» con la nevera por producto.

## Stock de patata en el inicio de los socios

El inicio del socio tiene, justo debajo de «Pedidos pendientes», la tarjeta «Stock de patata» (`workspace/StockQuick.tsx`): contar el stock de hoy en kg (al comprar o recontar) y, en la nevera, sumar una tirada (bolsas o kg) o poner el total de una variedad. API para socios, sin costes ni márgenes: `GET /stock/potato`, `POST /stock/potato/level`, `POST /stock/potato/fridge` (modo `add` o `set`). El resto de `/stock` sigue siendo solo del maestro. Ojo: si el stock se cuenta a mano y después se registra la factura de esa compra, los kilos se suman otra vez hasta el siguiente recuento.

## Personas de contacto

Tabla `contact_people` (migración 0043): por cliente o proveedor, varias personas con nombre, cargo (dueño, encargado…) y móvil (máx. 20). API `GET/POST /contacts/:id/people` y `PATCH/DELETE /contacts/:id/people/:personId`, maestro y socios (los socios ven la ficha de consulta `/contacto/:id`, sin precios ni cuentas, y editan las personas de contacto). La web (`contacts/PeopleSection.tsx`) muestra botones de WhatsApp (`utils/phone.ts`, asume +34 si no hay prefijo) y Llamar.

## Reparto del día y recordatorio de cobro

- `GET /orders/delivery-day?date=` (maestro y socios): pedidos abiertos con fecha de entrega hasta hoy, con teléfono, dirección y personas de contacto. Página `/reparto`: por parada, mapa, llamar/WhatsApp, nevera disponible por línea y botón «Hacer albarán» (`/ventas/nuevo/albaran?contactId=`). La nevera baja al EMITIR el albarán (no al marcar el avance del pedido) para no descontar dos veces.
- «Recordar cobro» (`invoices/PaymentReminderButton.tsx`, solo maestro): abre WhatsApp con el mensaje ya escrito (`utils/payment-reminder.ts`) al móvil del dueño/encargado o del cliente; botón en la ficha de la factura y en las facturas vencidas de la lista.

## Fotos y notas de voz en las notas

Tabla `note_attachments` (migración 0044) + archivos en MinIO (`<empresa>/notes/<nota>/<id>`). API: `POST /notes/:id/attachments` (JSON base64, imagen ≤ 4 MB o audio ≤ 6 MB, hasta 12 por nota; se comprueba la firma del archivo, no solo el tipo declarado), `GET`/`DELETE /notes/:id/attachments/:aid` (maestro y socios). `GET /notes` ya devuelve `attachments`. La web (`notes/NoteAttachments.tsx`) reduce las fotos a JPEG de 1600 px y graba voz con `MediaRecorder` (máx. 3 min; webm o mp4 según navegador). Los archivos se piden con la sesión y se muestran como URL temporal.

## Importación automática del Registro Maestro

El servidor importa el Registro Maestro cada 30 minutos (y 60 s después de arrancar) con la misma regla que el botón de Gastos: `finance/registry-auto-sync.ts` + `server.ts`. Las empresas y su propietario salen de `registry_sync_targets()` (migración 0045). Lee la hoja con el CSV de **exportación** (`/export?format=csv&gid=…`, en `scripts/deploy-private-staging.sh`), no con `gviz`: gviz deja vacías las celdas de fecha de las columnas con tipos mezclados y esas compras se saltaban. Reglas de la importación: se ignoran las filas que la propia app exportó («Generado automáticamente desde FactuPapa Next»); una celda vacía no es 0 (falta fecha, base, IVA o total → se avisa como «incompleta» y no se importa); número o proveedor como «EMITIDA»/«Original» entran como borrador para revisar, nunca confirmados. El resultado de la última pasada se ve en Gastos (`/purchases/registry-status` → `lastAutoSync`).

## Documentos (biblioteca de Drive)

Pantalla `/documentos` (solo maestro): lista todo lo que hay en la carpeta de gestión de Drive (`DEFAULT_DRIVE_ROOT_ID` en `apps/api/src/drive/library.ts`, o `DRIVE_LIBRARY_FOLDER_ID`) y dice qué compras faltan por registrar. Necesita el permiso `drive.readonly` en la conexión de Google (se pide con «Dar permiso de lectura de Drive»; el flujo OAuth ya pide ese scope). La lectura recorre el árbol con la API de Drive y guarda solo metadatos en `drive_files` (migración 0046); se refresca cada hora y con «Actualizar» (en segundo plano, `POST /drive/sync` → 202). Estado de una compra: **registrada** si hay una compra con el mismo enlace de Drive o con la misma fecha e importe (los nombres `AAAA-MM-DD_FACTURA_COMPRA_..._IMPORTE.ext` los pone el organizador), **sin registrar** si no, **duplicado** / **revisar** según la carpeta. «Crear compra» abre `/gastos/nuevo` con fecha, concepto y una nota con el enlace; no hay OCR. Si Google devuelve 401/403 (token caducado o permiso retirado) el estado queda en `error` y la pantalla pide volver a dar permiso.

## Bolsas hechas (tipo y cliente)

- `fridge_lines` (migración 0047) desglosa lo que hay en la nevera: tipo (bastón 12 mm con/sin piel, brava, panadera, gajo u «Otro»), bolsas, kg por bolsa y, opcionalmente, el cliente.
- Crear una línea suma sus kg a la nevera de la variedad (`adjustPotatoFridge` modo `add`); deshacer una pendiente los resta. «Entregada» solo la saca de la lista: el descuento de la nevera lo hacen las ventas, como siempre.
- API `/stock/fridge-lines` (GET, POST, POST `/:id/deliver`, DELETE `/:id`) para maestro y socios; sin costes. Web: `stock/MadeBags.tsx` en la pantalla Stock y en el inicio de los socios.

### Pizarra por preparar (0048)

- `fridge_lines.made_at` nulo = apuntada en la pizarra «por preparar» (no suma a la nevera). `POST /stock/fridge-lines/:id/made` la marca hecha y suma sus kg a la nevera; solo entonces se puede entregar. Borrar una línea solo resta de la nevera si estaba hecha y sin entregar.
- Web: el inicio (maestro y socios) tiene tres bloques separados: Pizarra (`Pizarra`), Stock nevera (+ `FridgeLinesList`) y Stock de patata total, todos en `workspace/StockQuick.tsx`. La pantalla Stock reutiliza `Pizarra` y `FridgeLinesList`.

## Borrar una factura emitida por error (0049)

- Las facturas emitidas son inmutables; la única puerta para borrarlas es `delete_mistaken_sales_invoice` (`POST /invoices/:id/delete-mistaken`, solo maestro). Solo vale para la factura con el número más alto de su serie y sin cobros ni documentos asociados.
- Reabre los albaranes que incluía, devuelve la secuencia a ese número y deja en `audit_events` (`invoice.deleted_by_mistake`) una copia completa de lo borrado. Si su PDF ya se había exportado a Drive, el PDF no se borra solo.
- 0050 amplía la función a borradores (reabre los albaranes que ya marcó como facturados) y a facturas canceladas. Web: botón «Borrar por error» / «Borrar borrador» en la ficha de la factura (solo maestro), junto a «Cancelar», que conserva la factura como cancelada. No ampliar esta puerta sin una petición explícita.

## Desglose de bolsas en los PDF (opcional)

- `sales/bags.ts` (`bagDetail`): para líneas en kg de patata (o con envase propio) devuelve «13 bolsas de 2,5 kg + 1 de 2 kg». Los PDF de albarán y factura lo imprimen bajo la línea solo con `?bags=1`; el correo de la factura con `{ "bags": true }`. Por defecto NO se imprime.
- Web: casilla `BagDetailToggle` (ficha de albarán/factura y formulario de albarán), recordada en el dispositivo (`utils/pdf-preferences.ts`) y aplicada a todas las descargas, impresiones y envíos. La exportación automática a Drive al emitir no lleva el desglose.

## Lector de facturas con Claude (Registro Maestro)

- El organizador de Drive (`apps-script/gonsol-drive-organizer`, desplegado desde la rama `codex/factupapa-next-quality-sweep`) lee y registra solo lo que entiende; lo demás va a la hoja `REVISION_CLAUDE` (Estado = pendiente) y se archiva en `REVISAR_MANUALMENTE`. Claude lo resuelve escribiendo el JSON de la columna *Resolución* y Estado = resuelto; la siguiente pasada del organizador lo registra, lo renombra y lo archiva. Ver el README del organizador.
- La importación del Registro (`syncPurchaseRegistry`) completa una compra apuntada a mano (borrador sin número, una sola línea, mismo proveedor, misma fecha y total ±0,05 €) con el número, el IVA y los importes de la factura real en vez de duplicarla; no toca los kilos.

### Variables de entorno de la API en staging

- `docker compose` solo pasa al contenedor `api` las variables listadas en `environment:` de `infrastructure/docker-compose.yml`. Una variable que está en el `.env` privado pero no en esa lista llega VACÍA a la app. Así dejó de importarse el Registro Maestro (faltaba `PURCHASE_REGISTRY_WEBAPP_URL`) entre el 3 de octubre y el 27 de noviembre de 2026. Toda variable nueva que lea la API se añade ahí y en `apps/api/test/compose-env.test.ts`.
- Para ver el estado real de producción sin acceso al servidor: commit con `[diagnose-registry-sync]` (script de solo lectura `scripts/diagnose-registry-sync.sh`, salida en el log del job de GitHub Actions).
- El `.env` privado se lee con `source`: `upsert_private_environment_value` guarda los valores ENTRE COMILLAS. Sin ellas, un valor con `&` (la URL del Registro Maestro lleva `&gid=`) se perdía en silencio y la app arrancaba sin la variable. Hay un test (`apps/api/test/deploy-env.test.ts`).
- `registry_sync_targets()` devuelve TODAS las empresas con propietario: el Registro Maestro se importa en cada una de ellas (hoy hay dos en staging). Al leer el diagnóstico, filtrar siempre por `company_id`: una misma factura aparece una vez por empresa y NO es un duplicado. La importación toma además un bloqueo por empresa para que dos pasadas a la vez no se pisen.

## Calculadora de costes (`/calculadora`)

Pantalla compartida (maestro y socios; es solo cliente, sin API), enlazada desde Otros > Herramientas y desde «Más» de los socios (no está en la pantalla principal). Los kilos suben de `kg por bolsa` en `kg por bolsa` (2,5) y el pedido se puede medir en kilos o en bolsas (`qtyUnit`). Sirve para presupuestar un pedido: kilos/semana, precio, costes marcables (patata con merma, bolsa, caja, luz y agua, etiquetas, transporte y filas propias), coste por kilo y por bolsa, ganancia por semana y mes con reparto entre socios, tabla «si cambias el precio» y precio para un margen por kilo buscado.

- Lógica pura en `apps/web/src/calculator/cost-calc.ts` (tests en `test/cost-calc.test.ts`); la pantalla en `pages/CostCalculatorPage.tsx`.
- El transporte es una opción más: desmarcado = recogen ellos; marcado = «Reparto en mi zona» (€/kg) o «Viaje con coste» (vehículo propio: consumo, km de ida, combustible, desgaste, peajes, horas; o transportista: €/viaje; viajes por semana y clientes que comparten).
- Los valores iniciales son los del Excel de márgenes (patata 0,52 €/kg, merma 15 %, bolsa 0,1045 €...). Los consumos por tipo de vehículo y el precio del combustible son orientativos: el usuario pone los reales.
- Todo se guarda en `localStorage` de ESTE dispositivo (`factupapa-cost-calculator`, `...-saved`); no hay API ni tablas. Si se quiere compartir entre dispositivos o traer costes reales de compras y ventas, es una fase posterior (migración aditiva + endpoint).
- Cifras sin IVA y sin costes fijos ni IRPF: es margen bruto por pedido.

## Diseño de tablet (≥ 900 px)

`apps/web/src/tablet-layout.css` (se importa el último en `main.tsx`) ensancha a 1240 px las pantallas de consulta y listas (inicio, Otros, facturas, gastos, stock, productos, pedidos/tareas/notas/cuentas, documentos, gestoría, calculadora) cuando hay barra lateral (iPad horizontal y escritorio). Inicio va a dos columnas; Otros muestra más accesos por fila; las listas de tarjetas van a dos columnas. Los formularios y fichas siguen estrechos a propósito. En móvil y tablet vertical no cambia nada.
La barra lateral (`.bottom-nav` ≥ 900 px) lleva `position: fixed` en `navigation.css`: sin eso, `styles.css` la deja `sticky` a partir de 960 px y empuja todo el contenido 700 px hacia abajo.
Para ver pantallas sin iniciar sesión: `VITE_DEMO=1 npx vite` (datos ficticios).

## Marca en facturas y albaranes (Origen Patatas)

La cabecera de los PDF (`drawBrand` en `apps/api/src/invoices/pdf.ts`, la usan facturas y albaranes) lleva el logo de Origen Patatas (PNG embebido en `invoices/brand-logo.ts`) y el nombre comercial «Origen Patatas». Se cambió el logo antiguo de Gonsol de la Vega.
El bloque EMISOR de cada PDF sigue mostrando el nombre y el NIF del perfil de la empresa (Ajustes > Empresa): son los datos fiscales y una factura debe llevar la razón social o nombre del emisor. Para facturar con otro nombre legal hay que cambiarlo en el perfil, y conviene confirmarlo antes con la gestoría.

## Convertir albaranes en factura (agrupar)

«Convertir en factura» en un albarán abre `sales/ConvertNotesDialog.tsx`: lista los albaranes emitidos y sin facturar del mismo cliente, marca por defecto los de la misma semana (lunes a domingo, aunque cruce de mes; `sales/convert-helpers.ts`) y crea UNA factura en borrador con todos los elegidos (`POST /invoices/from-delivery-notes`, que ya admitía varios). En la lista de albaranes también se pueden marcar varios («Facturar»); ya no se exige que sean del mismo mes, solo del mismo cliente.
Las líneas de la factura salen ordenadas por fecha del albarán, número y posición (antes, por el id interno del albarán). El período de la factura va del primer al último albarán y las fechas de entrega quedan registradas.

## Encontrar facturas en borrador
La lista de facturas (`GET /invoices`) pone los borradores primero (antes, al no tener número, quedaban los últimos y con más de 100 facturas ni salían) y hay un filtro rápido «Borradores». El detalle de un albarán facturado (`GET /delivery-notes/:id`, campo `invoice`) enlaza a su factura, también si es borrador. Para soltar un albarán de un borrador: abrir el borrador y «Borrar borrador» (los albaranes vuelven a «Emitido»).

## Tipo de factura (única, semanal, quincenal, mensual) — migración 0051
`invoices.period_kind` (null en las facturas anteriores) guarda el tipo y el PDF lo dice en «Tipo: Factura …» (`invoices/period-kind.ts`). Antes todo documento con fechas de periodo se mostraba «quincenal»: las facturas sin tipo siguen exactamente así (con periodo = quincenal, sin periodo = puntual) hasta que se edite el tipo. Se elige al crear la factura (SalesFormPage, que calcula el periodo según el tipo: semana de lunes a domingo, quincena 1–15/16–fin, mes completo), al convertir albaranes (ConvertNotesDialog propone el tipo según los albaranes marcados: uno = única, ≤7 días semanal, ≤16 quincenal, más mensual) y al editar una factura en borrador o emitida (el trigger de inmutabilidad deja cambiar `period_kind`, igual que las fechas de periodo). El cliente puede tener por defecto manual (única), semanal, quincenal o mensual.

## Remitente de las facturas por correo
`GmailIntegrationService.sendInvoice` envía como el correo de la empresa (Ajustes > Empresa, p. ej. contacto@origenpatatas.com) en vez de la cuenta de Google conectada. Gmail solo lo permite si esa dirección es la propia cuenta o está en la cuenta conectada como «Enviar como» y verificada: `chooseSender` consulta `users/me/settings/sendAs` (necesita el permiso de lectura de Gmail) y, si no está, envía desde la cuenta conectada con `Reply-To` al correo de la empresa y la app avisa de cómo añadirla. Si no se pudo consultar (sin permiso de lectura o error), se intenta con el correo de la empresa y se marca `fromUnverified`. La respuesta de `POST /invoices/:id/send-gmail` incluye `from`, `fromFallback` y `fromUnverified`. No hay forma de probar el envío real sin la cuenta de Google: verificar con un envío de prueba a un correo propio.

## Correo de facturas: «Correo» (compartir con PDF) y «Envío directo»
En el detalle de una factura emitida hay dos botones. **Correo** abre el menú de compartir del móvil/tablet con el PDF adjunto, el asunto y el texto (`invoices/email-draft.ts`); el usuario elige Gmail y desde qué cuenta envía, y el destinatario del cliente se copia al portapapeles (la API de compartir no permite rellenar «Para»). El PDF se precarga (`emailPdf`) porque Safari exige llamar a `navigator.share` en el mismo toque. Sin compartir archivos (ordenador) se descarga el PDF y se abre un `mailto:` con destinatario, asunto y texto. **Envío directo** (solo maestro) envía desde la app por la API de Gmail, con la lógica de remitente de la sección anterior.
Un enlace de Gmail o `mailto:` nunca puede llevar el PDF adjunto; por eso no se usa solo.

## Adjuntar foto o PDF a una compra registrada a mano (migración 0052)
El trigger `enforce_purchase_document_classification` (0022) exigía que la automatización hubiera clasificado el documento como factura de proveedor. Al retirar la IA, el archivo que sube la persona (`archiveDocument`: estado `uploaded`, `extracted_data = {}`) quedaba sin clasificar y guardar la compra daba 500 (`Source document is not an eligible supplier invoice`, 23514). 0052 deja pasar los documentos en estado `uploaded` con datos vacíos (los sube y asocia una persona); los de la automatización (Gmail, extracción) siguen necesitando la clasificación elegible. El formulario de compra repite la subida si se renueva la sesión y muestra el código del error cuando no es uno de los conocidos.
Diagnóstico sin acceso al servidor: commit con `[diagnose-uploads]` ejecuta `scripts/diagnose-uploads.sh` (estado del almacenamiento, últimas respuestas de `/purchase-documents` y `/purchases`, documentos recientes) antes de la auditoría.

## Clientes y proveedores activos / inactivos
«Inactivo» no borra nada: `contacts.is_active = false` conserva el contacto, sus facturas, cobros y datos fiscales. En el detalle (maestro) hay «Pasar a inactivo» (avisa si tiene pendiente de cobro) y, si ya lo está, «Reactivar» (`PATCH /contacts/:id {isActive:true}`). Los inactivos no salen al crear facturas, albaranes, pedidos ni compras (los selectores piden `isActive: true`); la lista de contactos tiene los filtros «Activos» e «Inactivos»; en Facturas/Albaranes se siguen viendo con su nombre (la consulta de nombres incluye inactivos). El NIF sigue ocupado por el contacto inactivo (índice único): al crear uno nuevo con ese NIF la app dice que lo reactive.

## Cambios de diciembre: pizarra fuera, reparto, dos neveras, bolsas primero, estadísticas (migración 0053)
- **Pizarra eliminada** de la web (inicio y Stock): se quitaron `MadeBags.tsx`, sus ayudantes, estilos y `fridgeLinesApi`. La API y la tabla `fridge_lines` siguen (no se borra nada); si hay bolsas hechas antiguas, ya forman parte del recuento de la nevera.
- **Quién reparte** (`customer_orders.deliverer`): `Irene` o `Roberto` (lista `DELIVERERS` en `workspace/orders.ts` y en la web; ampliar ahí). Se elige al crear el pedido, se cambia en la tarjeta del pedido y «Reparto de hoy» filtra por repartidor.
- **Dos neveras** (`fridge_stock.location` = `local` | `garage`, por defecto `local`): son las mismas patatas (el garaje está en casa, más cerca de donde se entrega): las ventas emitidas después del último recuento descuentan del TOTAL, primero del garaje y lo que falte del local; al contar una nevera se guarda también la estimación actual de la otra (`setFridgeStock`) para que ambas compartan fecha de recuento. `fridgeQuantity` es la suma (así sigue funcionando todo lo que ya la usaba); además `fridgeLocalQuantity`/`fridgeGarageQuantity` y, en `/stock/potato`, `fridgeLocalKg`/`fridgeGarageKg`. `POST /stock/potato/fridge` y `/stock/fridge` aceptan `location`.
- **Contactos**: por defecto se ve solo «Clientes» (orden de botones: Clientes, Proveedores, Ambos, Todos, Inactivos).
- **Cantidades en facturas y albaranes**: por defecto «Por bolsas/envases» si el producto los tiene (si no, la cantidad); también al añadir una línea en el detalle.
- **Estadísticas** (`/estadisticas`, Otros > Gestión del negocio; las ven también los socios): EN DIRECTO, esta semana frente a la anterior, NO histórico. `GET /stats/live` (`finance/live-stats.ts` + `FinanceService.liveStats`). Semanas de lunes a domingo (Europe/Madrid); día a día de la semana anterior y de la actual: pedidos recibidos (sin cancelados, por fecha de creación), kilos y ventas (facturas manuales + albaranes emitidos, como el stock) y margen ESTIMADO con `current_cost` (sin coste no entra en el margen); por producto con bolsas. La pantalla compara a la misma altura (hasta el mismo día de la semana) o contra la semana pasada entera, con barras acumuladas o por día. No volver a mostrar la semana pasada sola.
- Modo demostración con datos: `VITE_DEMO=1 VITE_API_BASE_URL=/demo-api` y llamar a `installDemoApi()` en `main.tsx` (no está activado por defecto; solo para ver pantallas en local).

## Corregir pedidos y lo hecho (migración 0054)
Un pedido abierto o ya hecho se puede editar entero (`requireEditable`: solo el cancelado se reabre antes con `POST /orders/:id/reopen`): cliente, fecha, repartidor, notas (`PATCH /orders/:id`), líneas (`PATCH /orders/:id/lines/:lineId`: cantidad pedida nunca por debajo de lo hecho, descripción, unidad, producto; añadir y quitar líneas) y lo hecho (`POST .../progress` con `delta` negativo o `done` exacto y un `note` opcional de 120 caracteres que sale en el historial: «se la llevó otro bar», «muestra»…). En la web: «Editar pedido», «Corregir lo hecho» en cada línea, pestaña «Cancelados» con «Reabrir pedido». Al subir lo pedido o bajar lo hecho, un pedido completado vuelve a pendiente solo.
Las estadísticas (`/estadisticas`, `GET /stats/live`) las ven también los socios por decisión del propietario, márgenes incluidos.

## Resultado de Inicio (balance real)
`FinanceService.summary`: resultado = facturas emitidas del periodo (`total`, con IVA) + albaranes emitidos SIN facturar (`subtotal`, SIN IVA: la mayoría no acaba en factura y un albarán solo lleva IVA si pasa a factura; no cambiarlo a `total`) − compras confirmadas (`total`) − gastos fijos de los meses del periodo (un fijo dado de baja este mes sigue contando este mes porque `ends_on` queda en la fecha de baja; en Gastos > «Todo» «Fijos / mes» solo cuenta los activos, de ahí que difieran). Los albaranes facturados cuentan solo como factura. La tarjeta enseña «Ventas (facturas + albaranes)» y un desglose «Cómo sale este resultado». El gráfico mensual (`monthlySummary`) usa EXACTAMENTE las mismas reglas (albaranes sin IVA, gastos fijos por solape de fechas sin filtrar por `is_active`) y hay un test que exige que Inicio y gráfico coincidan. `summary.notCounted` avisa de borradores (compras, facturas, albaranes) del periodo que NO cuentan hasta confirmarse/emitirse. Los socios ven el resultado de Inicio desde `PARTNER_HISTORY_FROM` (2026-11-01); Gastos y Documentos son solo del maestro.

## Análisis del cliente (consultor sin IA)
`GET /finance/customers/:id/insights` (`FinanceService.customerInsights`, lógica pura en `finance/customer-insights.ts`; solo maestro, un socio recibe 403 por la política de socios). Tarjeta «Análisis del cliente» en la ficha de cliente del maestro (`contacts/CustomerInsightsCard.tsx`): ventas y margen estimado del mes frente al mismo punto del mes anterior y al mes anterior entero, productos de los últimos 90 días y estimación de pedidos = media de kilos de las últimas 4 semanas completas (bolsas × kg de la bolsa) con fiabilidad alta/media/baja y aviso si lleva más de 1,5 veces su intervalo habitual sin pedir. Mismas reglas de venta y de coste que las estadísticas en directo. NO usa IA ni API de pago; si algún día se quiere un chat con Claude, que consuma estas mismas consultas (decisión del propietario: no pagar API). `AGENTS.md` sigue prohibiendo OCR/escáner/lectura de facturas con IA dentro de la app.

## Un solo escritor en el Registro maestro
Decisión del propietario (7 dic 2026): en la hoja del Registro maestro **escribe cada dato un solo programa**. Las COMPRAS del Registro las escribe el organizador de Drive (Apps Script); la app solo las lee (importación cada 30 min). La app ya NO vuelca compras a `REGISTRO`: las compras apuntadas a mano (sin `source_registry_key`) van a la pestaña `COMPRAS_APP` (cabecera propia, `integrations/google-export.ts`), y las importadas del Registro no se reexportan (solo se archiva su documento en Drive). Las VENTAS siguen en `REGISTRO` (la hoja de resumen las usa). Toda escritura en una hoja compartida es en una fila exacta (`integrations/sheet-rows.ts`, `planRowWrite`): nunca `append` (desplazaba las filas a T:V) y nunca la fila 1 (la cabecera se pisó con la FAC-146). El IVA de la fila de venta es el efectivo (cuota/base). Pendiente de decidir con el propietario: restaurar la cabecera de `REGISTRO` y recolocar FAC-152/153, y migrar al Registro v2 (hoy no lo usa nadie). Diagnóstico de solo lectura del balance: commit con `[diagnose-balance]` (`scripts/diagnose-balance.sh`).

### Una factura = una compra (sin doble lectura)
Diagnóstico del 7 dic 2026: ~24 compras (~1.947 €) estaban dobles porque el OCR leía la **fecha como número de factura** (`25-07-26`) y el organizador la registraba además de la fila buena. Reglas ya aplicadas: (1) el organizador (`sanitizeInvoiceNumber_`) nunca acepta una fecha como número; (2) `isDuplicateInvoice_` añade una segunda red proveedor+fecha+total (sin número fiable basta mismo día e importe; con número fiable solo choca con filas antiguas sin número fiable); (3) la importación de la app (`syncPurchaseRegistry`) trata un número-fecha como dudoso (borrador) y no importa una compra del mismo proveedor, día e importe si una de las dos tiene fecha en vez de número. Las filas dobles ya importadas NO se borran solas: la limpieza es supervisada (informe fila a fila y OK del propietario) y el despliegue del Apps Script se hace por su flujo habitual.

## Facturas y albaranes: nombre corto, sello y autoría

- En el PDF de facturas y albaranes se usa `documentLabel()` (`apps/api/src/invoices/document-names.ts`): si el producto tiene `documentName` manda ese; si no, se abrevian panadera→PN, bastón→BS, brava→BR, gajos→GJ. La app sigue mostrando el nombre completo. No se oculta el formato/descripción del producto (trazabilidad y requisitos de factura).
- Sello «PAGADO» en el PDF: factura con `paymentStatus='paid'`; albarán cuya factura asociada está cobrada entera (`DeliveryPdfData.paid`).
- `createdByName` (factura/albarán) solo se muestra en la app, nunca en el PDF. Sale de `public.member_display_name()` (security definer, solo miembros de la empresa de la sesión) porque `users` tiene RLS.
- Producción (`production_runs.contact_id`): cliente opcional por producción.

## Albarán cobrado y sello en la app

- Lista de albaranes: botón de cobro compacto (icono; verde y pulsable para quitar el cobro cuando ya está cobrado). Al marcar un albarán para facturar, la lista se limita a los albaranes de ese cliente (barra «Solo albaranes de X · Ver todos»). Marcar como cobrado no crea apunte en Cuentas si ya hay un ingreso igual (importe y ±10 días) apuntado a mano.
- Cobro con quién cobró (migraciones 0057/0058): al marcar un albarán como cobrado (`POST /delivery-notes/:id/paid {paid, side}`) o al registrar el cobro de una factura (`ledgerSide` en el pago) la app pregunta qué núcleo cobró (side_a/side_b) y anota solo el ingreso en Cuentas (`shared_ledger_entries.source_delivery_note_id` / `source_payment_id`). Si la factura incluye albaranes ya anotados, solo se anota la diferencia. Al desmarcar o borrar el cobro, el apunte se retira (borrado lógico).
- `delivery_note_payments` (migración 0056): una fila por albarán emitido marcado como cobrado (`POST /delivery-notes/:id/paid {paid}`; cualquier socio puede marcarlo). El PDF del albarán lleva el sello si está marcado o si su factura está cobrada entera.
- En la app el sello inclinado `PaidStamp` sale en tarjetas y detalle de facturas con `paymentStatus='paid'` y de albaranes con `paidAt`.
- Bandejas de entrada del agente de facturas (Apps Script): `99_PENDIENTE_DE_CLASIFICAR` (principal) y `00_INBOX_FACTURAS` (`extraInputFolderIds`, donde guarda Muse/WhatsApp).

## Importes, céntimos y fechas (22 dic 2026)
- Los importes se guardan con 4 decimales. Para ENSEÑARLOS en una factura usar `documentTotals()` (`apps/api/src/sales/money.ts`; en la web `displayTotals()`): base + IVA siempre suman el total impreso. El total a pagar no cambia, tampoco en facturas ya emitidas. Con varios tipos de IVA el PDF desglosa base y cuota de cada uno.
- `formatQuantity`/`formatMoney` son SOLO para mostrar (ponen puntos de miles). En un campo editable usar `decimalInput`/`amountInput`, y `parseDecimalInput` para leer importes: 1000 € salía como «1.000» y se registraba 1 €.
- Cantidad × envase: `multiplyDecimals` (API) o `packagesToQuantity` (web), nunca `String(a * b)`.
- «Hoy» en la API es `todayIso()` y la sesión de PostgreSQL usa `Europe/Madrid`; no usar `toISOString().slice(0, 10)` para la fecha actual.
- Cancelar o borrar un albarán cobrado retira también su ingreso de Cuentas (borrado lógico).
