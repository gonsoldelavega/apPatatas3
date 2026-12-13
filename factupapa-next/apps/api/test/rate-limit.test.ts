import assert from "node:assert/strict";
import { test } from "node:test";
import { LoginRateLimiter } from "../src/auth/rate-limit.js";

test("el rate limit bloquea al superar la ventana y se recupera después", () => {
  let now = 1_000;
  const limiter = new LoginRateLimiter(2, 500, () => now);
  assert.equal(limiter.consume("client"), true);
  assert.equal(limiter.consume("client"), true);
  assert.equal(limiter.consume("client"), false);
  now += 500;
  assert.equal(limiter.consume("client"), true);
});

test("el limitador no crece sin límite con claves inventadas", () => {
  let now = 0;
  const limiter = new LoginRateLimiter(2, 1_000, () => now);
  for (let i = 0; i < 20_000; i++) limiter.consume(`ip|usuario-${i}`);
  assert.ok((limiter as unknown as { entries: Map<string, unknown> }).entries.size <= 5_000);
  now = 5_000;
  assert.equal(limiter.consume("ip|nuevo"), true);
});
