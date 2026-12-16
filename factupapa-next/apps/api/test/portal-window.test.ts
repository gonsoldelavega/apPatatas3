import assert from "node:assert/strict";
import { test } from "node:test";
import { productRules, validDeliveryWindow, windowText } from "../src/portal/rules.js";
import { isoWeekday, nextOccurrence } from "../src/portal/standing.js";
import { addDays, madridNow, orderWindow, slotsText } from "../src/portal/window.js";

test("madridNow usa la hora de Madrid (invierno UTC+1)", () => {
  assert.deepEqual(madridNow(new Date("2026-12-12T17:30:00Z")), { date: "2026-12-12", time: "18:30" });
  assert.deepEqual(madridNow(new Date("2026-12-12T23:30:00Z")), { date: "2026-12-13", time: "00:30" });
});

test("antes de la hora límite se puede pedir para mañana; después, para pasado mañana", () => {
  const before = orderWindow(new Date("2026-12-12T16:59:00Z"), "18:00:00"); // 17:59 en Madrid
  assert.equal(before.minDate, "2026-12-13");
  assert.equal(before.afterCutoff, false);
  const exactly = orderWindow(new Date("2026-12-12T17:00:00Z"), "18:00"); // 18:00 en Madrid: aún vale
  assert.equal(exactly.minDate, "2026-12-13");
  const after = orderWindow(new Date("2026-12-12T17:01:00Z"), "18:00");
  assert.equal(after.minDate, "2026-12-14");
  assert.equal(after.afterCutoff, true);
  assert.equal(after.maxDate, "2027-01-11");
});

test("addDays cruza fin de mes y de año", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-02-27", 2), "2026-03-01");
});

test("slotsText ignora franjas desconocidas", () => {
  assert.equal(slotsText(["07-09", "xx", "13-15"]), "7:00 – 9:00, 13:00 – 15:00");
});

test("la antelación de 48 h retrasa la primera fecha un día más", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  assert.equal(orderWindow(now, "18:00", 1).minDate, "2026-12-13");
  assert.equal(orderWindow(now, "18:00", 2).minDate, "2026-12-14");
  assert.equal(orderWindow(new Date("2026-12-12T18:00:00Z"), "18:00", 2).minDate, "2026-12-15");
});

test("reglas por producto: solo la patata lleva precio; lo demás se pide 'a consultar'; ajo/cebolla pelados, 48 h", () => {
  for (const name of ["Patata agria 2,5 kg", "Agria", "AGRIA lavada 25 kg", "Monalisa", "Mona Lisa 25 kg", "Kennebec", "Red Pontiac", "Patatas cortadas panadera", "Bastón 12 mm con piel", "Gajo con piel", "Bravas"]) {
    assert.deepEqual(productRules(name), { priceOnRequest: false, leadDays: 1 }, name);
  }
  for (const name of ["Ajo", "Cebolla", "Lechuga", "Limones", "Col", "Zanahoria", "Pimiento verde"]) {
    assert.equal(productRules(name).priceOnRequest, true, name);
  }
  assert.deepEqual(productRules("Ajo pelado"), { priceOnRequest: true, leadDays: 2 });
  assert.deepEqual(productRules("CEBOLLA PELADA"), { priceOnRequest: true, leadDays: 2 });
  assert.deepEqual(productRules("Cebollas peladas 5 kg"), { priceOnRequest: true, leadDays: 2 });
  assert.deepEqual(productRules("Cebolla sin pelar"), { priceOnRequest: true, leadDays: 1 });
});

test("horario libre: de/hasta con mínimo de 15 min y dentro del reparto", () => {
  assert.equal(validDeliveryWindow("09:30", "10:00"), true);
  assert.equal(validDeliveryWindow("12:00", "14:00"), true);
  assert.equal(validDeliveryWindow("10:00", "10:10"), false);
  assert.equal(validDeliveryWindow("14:00", "12:00"), false);
  assert.equal(validDeliveryWindow("04:00", "06:00"), false);
  assert.equal(validDeliveryWindow("9:30", "10:00"), false);
  assert.equal(windowText("09:30:00", "10:00:00"), "09:30 – 10:00");
});

test("pedidos fijos: día ISO y próxima fecha estrictamente futura", () => {
  assert.equal(isoWeekday("2026-12-14"), 1, "lunes");
  assert.equal(isoWeekday("2026-12-20"), 7, "domingo");
  assert.equal(nextOccurrence("2026-12-13", 1), "2026-12-14");
  assert.equal(nextOccurrence("2026-12-14", 1), "2026-12-21", "si hoy es ese día, el siguiente es el de la semana que viene");
  assert.equal(nextOccurrence("2026-12-30", 5), "2027-01-01");
});
