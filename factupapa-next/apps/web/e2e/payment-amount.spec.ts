import { expect, test } from "@playwright/test";

const email = process.env.DEMO_USER_EMAIL ?? "demo@example.test";
const password = process.env.DEMO_USER_PASSWORD ?? "Demo-password-only-1234";
const apiUrl = process.env.API_URL ?? "http://127.0.0.1:4100";
const origin = new URL(process.env.WEB_URL ?? "http://127.0.0.1:4173").origin;

test("cobrar 1.000 € desde la ficha registra 1.000 € (no 1 €) y los botones caben en la tarjeta", async ({ page, playwright }) => {
  const api = await playwright.request.newContext();
  const login = await api.post(`${apiUrl}/auth/login`, { headers: { Origin: origin }, data: { email, password } });
  const headers = { Authorization: `Bearer ${(await login.json()).accessToken}` };
  const contacts = await (await api.get(`${apiUrl}/contacts?pageSize=20`, { headers })).json();
  const contactId = contacts.items.find((item: { type: string }) => item.type !== "supplier").id;
  const invoice = await (await api.post(`${apiUrl}/invoices`, { headers, data: { contactId, series: `MIL${Date.now() % 1_000_000}`, issueDate: "2026-07-15" } })).json();
  expect((await api.post(`${apiUrl}/invoices/${invoice.id}/lines`, { headers, data: { description: "Prueba", quantity: "1000", unit: "kg", unitPrice: "1", taxRate: "0" } })).ok()).toBe(true);
  expect((await api.post(`${apiUrl}/invoices/${invoice.id}/issue`, { headers, data: {} })).ok()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar en FactuPapa" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto(`/ventas/facturas/${invoice.id}`);
  const collect = page.getByRole("button", { name: "Registrar cobro" });
  const card = (await page.locator(".payment-card").boundingBox())!;
  const button = (await collect.boundingBox())!;
  expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width);
  await collect.click();
  await expect(page.getByLabel("Importe cobrado")).toHaveValue("1000");
  await api.dispose();
});
