import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWeeklyKg } from "../src/assistant/weekly-kg.js";
import { createAssistantRoutes, hashAssistantKey, keyMatches } from "../src/assistant/routes.js";

const rows = [
  { date: "2026-12-14", client: "Bar A", product: "Patata 2,5", unit: "kg", qty: 100 },
  { date: "2026-12-20", client: "Bar B", product: "Patata 2,5", unit: "kg", qty: 50 },
  { date: "2026-12-21", client: "Bar A", product: "Patata 2,5", unit: "kg", qty: 30 },
  { date: "2026-12-22", client: "Bar A", product: "Aceite", unit: "l", qty: 9 },
  { date: "2026-12-23", client: "Bar B", product: "Sin unidad", unit: null, qty: null },
];

test("kilos por semana de lunes a domingo, solo kg, con la semana en curso marcada", () => {
  const weeks = buildWeeklyKg("2026-12-23", rows, 2);
  assert.deepEqual(weeks.map((w) => [w.weekStart, w.kg, w.current]), [["2026-12-14", 150, false], ["2026-12-21", 30, true]]);
  assert.deepEqual(weeks[0]!.byClient, [{ client: "Bar A", kg: 100 }, { client: "Bar B", kg: 50 }]);
});

test("la clave se compara por hash y rechaza lo corto o distinto", () => {
  const key = "k".repeat(40);
  const hash = hashAssistantKey(key);
  assert.equal(keyMatches(key, hash), true);
  assert.equal(keyMatches("otra".repeat(10), hash), false);
  assert.equal(keyMatches(undefined, hash), false);
  assert.equal(keyMatches("corta", hash), false);
});

const call = (handler: ReturnType<typeof createAssistantRoutes>, path: string, headers: Record<string, string> = {}, method = "GET") =>
  handler({ request: { method, headers }, response: {}, url: new URL(`http://x${path}`) } as never);

test("sin clave configurada el acceso está apagado; con clave, solo lectura y sin clave válida no entra", async () => {
  const log = () => undefined;
  const off = createAssistantRoutes({ pool: {} as never, finance: {} as never, keySha256: undefined, log });
  await assert.rejects(call(off, "/assistant/stock"), { message: "not_found" });
  assert.equal(await call(off, "/contacts"), false);
  const on = createAssistantRoutes({ pool: {} as never, finance: {} as never, keySha256: hashAssistantKey("k".repeat(40)), log });
  await assert.rejects(call(on, "/assistant/stock", {}, "POST"), { message: "forbidden" });
  await assert.rejects(call(on, "/assistant/stock", { "x-assistant-key": "mala".repeat(10) }), { message: "forbidden" });
});

test("tras 10 intentos fallidos seguidos se bloquea con 429", async () => {
  const on = createAssistantRoutes({ pool: {} as never, finance: {} as never, keySha256: hashAssistantKey("k".repeat(40)), log: () => undefined });
  for (let i = 0; i < 10; i += 1) await assert.rejects(call(on, "/assistant/stock", { "x-assistant-key": "x".repeat(40) }));
  await assert.rejects(call(on, "/assistant/stock", { "x-assistant-key": "k".repeat(40) }), { message: "portal_too_many_attempts" });
});
