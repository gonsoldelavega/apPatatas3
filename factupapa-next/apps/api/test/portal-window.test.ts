import assert from "node:assert/strict";
import { test } from "node:test";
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
