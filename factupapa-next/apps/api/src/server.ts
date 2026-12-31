import { createDocumentLookup } from "./authz/guard.js";
import { TeamService } from "./team/service.js";
import { TaxService } from "./tax/service.js";
import { createTaxRoutes } from "./tax/routes.js";
import { CompanyService } from "./company/service.js";
import { createCompanyRoutes } from "./company/routes.js";
import { createContactPeopleRoutes } from "./contact-people/routes.js";
import { createFridgeLinesRoutes } from "./stock/fridge-lines-routes.js";
import { FridgeLinesService } from "./stock/fridge-lines.js";
import { ContactPeopleService } from "./contact-people/service.js";
import { createWorkspaceRoutes } from "./workspace/routes.js";
import { createPortalAdminRoutes, createPortalRoutes } from "./portal/routes.js";
import { PortalService } from "./portal/service.js";
import { PortalDocumentsService } from "./portal/documents.js";
import { PortalStandingService } from "./portal/standing.js";
import { PortalIncidentsService } from "./portal/incidents.js";
import { PortalPaymentInfoService } from "./portal/payment-info.js";
import { ProductImagesService } from "./portal/images.js";
import { CompositeNotifier, TelegramNotifier } from "./portal/notify.js";
import { NotesService } from "./workspace/notes.js";
import { NoteAttachmentsService, S3AttachmentStore } from "./workspace/attachments.js";
import { TasksService } from "./workspace/tasks.js";
import { OrdersService } from "./workspace/orders.js";
import { LedgerService } from "./workspace/ledger.js";
import { createTeamRoutes } from "./team/routes.js";
import { createApp } from "./app.js";
import { AuthRepository } from "./auth/repository.js";
import { AuthService } from "./auth/service.js";
import { GoogleOAuthService } from "./auth/google.js";
import { loadConfig } from "./config.js";
import { createDatabaseProbe } from "./database/client.js";
import { ContactService } from "./contacts/service.js";
import { createContactRoutes } from "./contacts/routes.js";
import { ProductService } from "./products/service.js";
import { createProductRoutes } from "./products/routes.js";
import { PricingService } from "./pricing/service.js";
import { createPricingRoutes } from "./pricing/routes.js";
import { ImportService } from "./imports/service.js";
import { createImportRoutes } from "./imports/routes.js";
import { DeliveryNoteService } from "./delivery-notes/service.js";
import { createDeliveryNoteRoutes } from "./delivery-notes/routes.js";
import { InvoiceService } from "./invoices/service.js";
import { createInvoiceRoutes } from "./invoices/routes.js";
import { ImportMappingService } from "./imports/mappings.js";
import { createImportMappingRoutes } from "./imports/mapping-routes.js";
import { createReadiness } from "./health/readiness.js";
import { log } from "./observability/logger.js";
import { createDriveRoutes } from "./drive/routes.js";
import { DEFAULT_DRIVE_ROOT_ID, DriveLibraryService } from "./drive/library.js";
import { createRegistryAutoSync, loadRegistrySyncTargets } from "./finance/registry-auto-sync.js";
import { SalesPreferencesService } from "./sales-preferences/service.js";
import { createSalesPreferencesRoutes } from "./sales-preferences/routes.js";
import { FinanceService } from "./finance/service.js";
import { createFinanceRoutes } from "./finance/routes.js";
import { createAssistantRoutes } from "./assistant/routes.js";
import { AccountsService } from "./accounts/service.js";
import { createAccountsRoutes } from "./accounts/routes.js";
import { GmailIntegrationService } from "./integrations/gmail.js";
import { createGmailRoutes } from "./integrations/gmail-routes.js";
import { GoogleInvoiceExporter } from "./integrations/google-export.js";
import { createGoogleExportRoutes } from "./integrations/google-export-routes.js";

const config = loadConfig();
const database = createDatabaseProbe(config.databaseUrl);
const auth = await AuthService.create({
  repository: new AuthRepository(database.pool),
  jwtSecret: config.jwtSecret,
  accessTokenTtlSeconds: config.accessTokenTtlSeconds,
  refreshTokenTtlDays: config.refreshTokenTtlDays,
  loginRateLimitMax: config.loginRateLimitMax,
  loginRateLimitWindowMs: config.loginRateLimitWindowMs,
});
const googleOAuth = config.googleOAuth
  ? new GoogleOAuthService(config.googleOAuth)
  : undefined;
const gmail = config.googleOAuth
  ? new GmailIntegrationService(database.pool, {
      ...config.googleOAuth,
      redirectUri: new URL(
        "/api/integrations/gmail/callback",
        config.googleOAuth.frontendUrl,
      ).toString(),
      encryptionSecret: config.jwtSecret,
    })
  : undefined;
const contacts = new ContactService(database.pool);
const products = new ProductService(database.pool);
const pricing = new PricingService(database.pool);
const imports = new ImportService(database.pool, {
  maximumBytes: config.importMaximumBytes,
  maximumRows: config.importMaximumRows,
  previewRows: config.importPreviewRows,
});
const importMappings = new ImportMappingService(database.pool);
const deliveryNotes = new DeliveryNoteService(database.pool);
const invoices = new InvoiceService(database.pool);
const salesPreferences = new SalesPreferencesService(database.pool);
const finance = new FinanceService(
  database.pool,
  config.s3Endpoint && config.s3AccessKey && config.s3SecretKey
    ? {
        endpoint: config.s3Endpoint,
        bucket: config.s3Bucket,
        accessKey: config.s3AccessKey,
        secretKey: config.s3SecretKey,
      }
    : undefined,
  {
    ownTaxIds: config.ownTaxIds,
    visionModel: config.anthropicModel,
    budget: {
      dailyAttempts: config.ocrDailyAttemptLimit,
      monthlyAttempts: config.ocrMonthlyAttemptLimit,
      monthlyMicrousd: config.ocrMonthlyBudgetMicrousd,
    },
    ...(config.anthropicApiKey
      ? { anthropicApiKey: config.anthropicApiKey }
      : {}),
  },
  config.purchaseRegistryUrl
    ? {
        url: config.purchaseRegistryUrl,
        ...(config.purchaseRegistryToken
          ? { token: config.purchaseRegistryToken }
          : {}),
      }
    : undefined,
  gmail
    ? {
        access: async (identity) => {
          const google = await gmail.googleAccess(identity);
          return { token: google.token, scopes: google.scopes };
        },
        spreadsheetId: config.googleMasterSpreadsheetId,
        sheetName: config.googleMasterSheetName,
      }
    : undefined,
);
const accounts = new AccountsService(
  database.pool,
  gmail ? (identity, invoiceId) => gmail.sendPaidInvoiceEmail(identity, invoiceId) : undefined,
);
const ordersService = new OrdersService(database.pool);
// Avisos de pedidos nuevos del portal: Telegram si hay bot configurado (sin él, solo el aviso dentro de la app).
const telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const telegramChats = (process.env.TELEGRAM_CHAT_ID ?? "").split(",").map((value) => value.trim()).filter(Boolean);
const productImages = new ProductImagesService(database.pool);
const portalNotifier = telegramToken && telegramChats.length
  ? new CompositeNotifier([
      new TelegramNotifier({
        botToken: telegramToken,
        chatIds: telegramChats,
        ...(config.googleOAuth?.frontendUrl ? { appUrl: config.googleOAuth.frontendUrl.replace(/\/$/, "") } : {}),
      }),
    ])
  : undefined;
const portal = new PortalService(database.pool, portalNotifier);
const portalIncidents = new PortalIncidentsService(database.pool, portalNotifier);
const portalPayment = new PortalPaymentInfoService(database.pool);
// Pedidos fijos semanales: cada 15 minutos se crean los que toquen (quedan «por confirmar»).
const portalStanding = new PortalStandingService(database.pool, portal);
const standingTimer = setInterval(() => void portalStanding.generateDue().catch((error: unknown) => log("warn", { event: "portal.standing.run_failed", error: error instanceof Error ? error.message : "unknown" })), 15 * 60_000);
standingTimer.unref();
setTimeout(() => void portalStanding.generateDue().catch(() => undefined), 90_000).unref();
// Biblioteca de Drive: lista de archivos de la carpeta de gestión (necesita la conexión de Google con permiso de lectura).
const driveLibrary = gmail
  ? new DriveLibraryService(database.pool, {
      access: async (identity) => {
        const google = await gmail.googleAccess(identity);
        return { token: google.token, scopes: google.scopes };
      },
      rootFolderId: process.env.DRIVE_LIBRARY_FOLDER_ID?.trim() || DEFAULT_DRIVE_ROOT_ID,
    })
  : undefined;
const googleExporter = gmail
  ? new GoogleInvoiceExporter(database.pool, gmail, {
      spreadsheetId: config.googleMasterSpreadsheetId,
      registrySheet: config.googleMasterSheetName,
      linesSheet: config.googleLinesSheetName,
      ...(config.googleDriveFolderId ? { folderId: config.googleDriveFolderId } : {}),
      ...(config.googleDriveSalesFolderId ? { salesFolderId: config.googleDriveSalesFolderId } : {}),
      ...(config.googleDrivePurchasesFolderId ? { purchasesFolderId: config.googleDrivePurchasesFolderId } : {}),
      ...(config.s3Endpoint && config.s3AccessKey && config.s3SecretKey ? { storage: { endpoint: config.s3Endpoint, bucket: config.s3Bucket, accessKey: config.s3AccessKey, secretKey: config.s3SecretKey } } : {}),
    })
  : undefined;
const server = createApp({
  database,
  auth,
  version: config.appVersion,
  corsAllowedOrigins: config.corsAllowedOrigins,
  authCookie: {
    name: config.authCookieName,
    secure: config.authCookieSecure,
    maxAgeSeconds: config.refreshTokenTtlDays * 86_400,
    path: config.authCookiePath,
  },
  ...(googleOAuth ? { googleOAuth } : {}),
  readiness: createReadiness({
    database,
    timeoutMs: config.dependencyTimeoutMs,
    ...(config.redisUrl ? { redisUrl: config.redisUrl } : {}),
    ...(config.s3Endpoint && config.s3AccessKey && config.s3SecretKey
      ? {
          s3: {
            endpoint: config.s3Endpoint,
            bucket: config.s3Bucket,
            accessKey: config.s3AccessKey,
            secretKey: config.s3SecretKey,
          },
        }
      : {}),
  }),
  documents: createDocumentLookup(database.pool),
  metrics: {
    allowRemote: config.internalMetricsAllowRemote,
    pool: database.pool,
    ...(config.internalMetricsToken
      ? { token: config.internalMetricsToken }
      : {}),
  },
  routes: [
    // Primero: solo atiende /assistant/ (con su propia clave) y deja pasar todo lo demás.
    createAssistantRoutes({ pool: database.pool, finance, keySha256: config.assistantReadKeySha256, log }),
    // Portal de pedidos (va primero: su sesión es propia): rutas del cliente (/portal/*, sesión propia) y del equipo (/portal-admin/*).
    createPortalRoutes(portal, new PortalDocumentsService(database.pool, deliveryNotes, invoices), productImages, portalStanding, portalIncidents, portalPayment),
    createPortalAdminRoutes(auth, portal, ordersService, productImages, portalIncidents, portalPayment),
    createTeamRoutes(auth, new TeamService(database.pool)),
    createGmailRoutes(auth, gmail, finance, config.authCookieSecure),
    ...(googleExporter ? [createGoogleExportRoutes(auth, googleExporter)] : []),
    createAccountsRoutes(auth, accounts),
    createFinanceRoutes(auth, finance),
    createSalesPreferencesRoutes(auth, salesPreferences),
    createInvoiceRoutes(auth, invoices, async (identity, invoiceId) => {
      // La factura ya está borrada o anulada: un fallo de Google no puede convertirlo en error para el usuario.
      await googleExporter?.markVoided(identity, invoiceId).catch((error: unknown) => console.error("registry_void_failed", invoiceId, error instanceof Error ? error.message : "unknown"));
    }),
    createDeliveryNoteRoutes(auth, deliveryNotes),
    createImportMappingRoutes(auth, importMappings),
    createImportRoutes(auth, imports),
    createPricingRoutes(auth, pricing),
    createContactRoutes(auth, contacts),
    createProductRoutes(auth, products),
    // Pedidos, tareas, notas y cuentas entre núcleos (maestro y socios). Solo atiende sus rutas.
    createWorkspaceRoutes(auth, {
      notes: new NotesService(database.pool),
      attachments: new NoteAttachmentsService(
        database.pool,
        config.s3Endpoint && config.s3AccessKey && config.s3SecretKey
          ? new S3AttachmentStore({ endpoint: config.s3Endpoint, bucket: config.s3Bucket, accessKey: config.s3AccessKey, secretKey: config.s3SecretKey })
          : undefined,
      ),
      tasks: new TasksService(database.pool),
      orders: ordersService,
      ledger: new LedgerService(database.pool),
    }),
    // Ficha de la empresa (solo maestro): solo atiende /company/profile.
    createCompanyRoutes(auth, new CompanyService(database.pool)),
    ...(driveLibrary ? [createDriveRoutes(auth, driveLibrary)] : []),
    createContactPeopleRoutes(auth, new ContactPeopleService(database.pool)),
    createFridgeLinesRoutes(auth, new FridgeLinesService(database.pool, finance)),
    // Gestoría (solo maestro). Va al final: solo atiende /tax/*.
    createTaxRoutes(auth, new TaxService(database.pool)),
  ],
});

server.listen(config.port, config.host, () => {
  log("info", {
    event: "service.started",
    host: config.host,
    port: config.port,
    serviceVersion: config.appVersion,
  });
});

// Purchase ingestion from Gmail is intentionally owned by the external
// Drive/Sheets organizer. Do not schedule GmailIntegrationService.syncDueInboxes
// here: that path performs OCR/classification and can create confirmed purchases.
const googleExportTimer = googleExporter
  ? setInterval(() => void googleExporter.processDue(100), 60_000)
  : undefined;
googleExportTimer?.unref();
if (googleExporter) setTimeout(() => void googleExporter.processDue(100), 45_000).unref();

// Registro Maestro de compras -> Factupapa Next: importación automática cada 30 minutos (y al arrancar).
// Misma regla que el botón «Importar Registro Maestro» de Gastos: idempotente, sin duplicados y solo filas del registro.
const REGISTRY_SYNC_EVERY_MS = 30 * 60_000;
let registryTimer: NodeJS.Timeout | undefined;
if (finance.purchaseRegistryStatus().configured) {
  const runRegistrySync = createRegistryAutoSync({
    targets: () => loadRegistrySyncTargets(database.pool),
    sync: async (identity) => {
      const result = await finance.syncPurchaseRegistry(identity);
      log("info", { event: "purchase_registry.source", source: finance.purchaseRegistryStatus().source });
      return result;
    },
    record: (result) => finance.recordAutoSync(result),
    log,
  });
  registryTimer = setInterval(() => void runRegistrySync(), REGISTRY_SYNC_EVERY_MS);
  registryTimer.unref();
  // Cada hora se refresca también la lista de archivos de Drive (si ya se dio permiso de lectura).
  if (driveLibrary) {
    const refreshDrive = async () => {
      for (const target of await loadRegistrySyncTargets(database.pool)) {
        const identity = { userId: target.userId, companyId: target.companyId, email: target.email, displayName: target.displayName, companyName: target.companyName, role: "owner", familyId: "00000000-0000-4000-8000-000000000000" };
        if (!(await driveLibrary.status(identity).then((state) => state.needsPermission).catch(() => true))) driveLibrary.start(identity);
      }
    };
    const driveTimer = setInterval(() => void refreshDrive().catch(() => undefined), 60 * 60_000);
    driveTimer.unref();
    setTimeout(() => void refreshDrive().catch(() => undefined), 90_000).unref();
  }
  setTimeout(() => void runRegistrySync(), 60_000).unref();
}

async function shutdown(signal: string) {
  if (registryTimer) clearInterval(registryTimer);
  if (googleExportTimer) clearInterval(googleExportTimer);
  log("info", {
    event: "service.stopping",
    signal,
    serviceVersion: config.appVersion,
  });
  server.close(async () => {
    await database.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));