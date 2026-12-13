import { log } from "../observability/logger.js";
import type { PortalNotifier, PortalOrderSummary } from "./service.js";
import type { IncidentNotifier } from "./incidents.js";

export interface TelegramConfig {
  botToken: string;
  chatIds: string[];
  appUrl?: string;
}

/** Aviso por Telegram de un pedido nuevo. Si falla, se registra y el pedido sigue (no bloquea al cliente). */
export class TelegramNotifier implements PortalNotifier, IncidentNotifier {
  constructor(private readonly config: TelegramConfig, private readonly fetcher: typeof fetch = fetch) {}

  static messageFor(summary: PortalOrderSummary, appUrl?: string): string {
    const total = Number(summary.total).toFixed(2).replace(".", ",");
    return [
      `🛒 Nuevo pedido de ${summary.contactName}`,
      `${summary.lines} ${summary.lines === 1 ? "producto" : "productos"} · ${total} € (IVA incl.)`,
      `Para el ${summary.deliveryDate.split("-").reverse().join("/")} · horario orientativo: ${summary.slots || "sin indicar"}`,
      summary.wantsInvoice ? "Quiere factura" : "Prefiere solo albarán",
      appUrl ? `Confírmalo en: ${appUrl}/pedidos` : "Confírmalo en Factupapa → Pedidos.",
    ].join("\n");
  }

  async newOrder(summary: PortalOrderSummary): Promise<void> {
    await this.send(TelegramNotifier.messageFor(summary, this.config.appUrl));
  }

  async newIncident(summary: { contactName: string; deliveryNote: string; kind: string; note: string }): Promise<void> {
    await this.send([`⚠️ Incidencia de ${summary.contactName}`, `Albarán ${summary.deliveryNote} · ${summary.kind}`, summary.note.slice(0, 300), "Respóndela en Factupapa → Pedidos → Del portal."].join("\n"));
  }

  private async send(text: string): Promise<void> {
    for (const chatId of this.config.chatIds) {
      try {
        const response = await this.fetcher(`https://api.telegram.org/bot${this.config.botToken}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!response.ok) log("warn", { event: "portal_telegram_failed", status: response.status });
      } catch {
        log("warn", { event: "portal_telegram_failed" });
      }
    }
  }
}

/** Reúne varios avisos: si uno falla no afecta a los demás. */
export class CompositeNotifier implements PortalNotifier, IncidentNotifier {
  constructor(private readonly notifiers: Array<PortalNotifier & Partial<IncidentNotifier>>) {}
  async newOrder(summary: PortalOrderSummary): Promise<void> {
    await Promise.allSettled(this.notifiers.map((notifier) => notifier.newOrder(summary)));
  }
  async newIncident(summary: { contactName: string; deliveryNote: string; kind: string; note: string }): Promise<void> {
    await Promise.allSettled(this.notifiers.map((notifier) => notifier.newIncident?.(summary)));
  }
}
