import { expect, test } from "@playwright/test";

const email = process.env.DEMO_USER_EMAIL ?? "demo@example.test";
const password = process.env.DEMO_USER_PASSWORD ?? "Demo-password-only-1234";
const apiUrl = process.env.API_URL ?? "http://127.0.0.1:4100";

test("cobrar 1.000 € desde la ficha registra 1.000 € (no 1 €) y los botones caben en la tarjeta", async ({ page, playwright }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-360", "Basta el ancho más estrecho.");
  // Un solo inicio de sesión, reutilizando su token: el servidor limita los accesos por cuenta (50 cada 15 min) y la
  // batería completa ya se acerca a ese tope.
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  const loggedIn = page.waitForResponse((response) => response.url().endsWith("/auth/login") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Entrar en FactuPapa" }).click();
  const headers = { Authorization: `Bearer ${(await (await loggedIn).json()).accessToken}` };
  await expect(page).toHaveURL(/\/$/);
  const api = await playwright.request.newContext();
  const contacts = await (await api.get(`${apiUrl}/contacts?pageSize=20`, { headers })).json();
  const contactId = contacts.items.find((item: { type: string }) => item.type !== "supplier").id;
  const invoice = await (await api.post(`${apiUrl}/invoices`, { headers, data: { contactId, series: `MIL${Date.now() % 1_000_000}`, issueDate: "2026-07-15" } })).json();
  expect((await api.post(`${apiUrl}/invoices/${invoice.id}/lines`, { headers, data: { description: "Prueba", quantity: "1000", unit: "kg", unitPrice: "1", taxRate: "0" } })).ok()).toBe(true);
  expect((await api.post(`${apiUrl}/invoices/${invoice.id}/issue`, { headers, data: {} })).ok()).toBe(true);

  await page.goto(`/ventas/facturas/${invoice.id}`);
  const collect = page.getByRole("button", { name: "Registrar cobro" });
  const card = (await page.locator(".payment-card").boundingBox())!;
  const button = (await collect.boundingBox())!;
  expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width);
  await collect.click();
  await expect(page.getByLabel("Importe cobrado")).toHaveValue("1000");
  await api.dispose();
});
