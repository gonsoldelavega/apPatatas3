import assert from "node:assert/strict";
import test from "node:test";
import type { IncomingMessage } from "node:http";
import { clientAddress } from "../src/http/request.js";

function fake(peer: string, forwarded?: string | string[]): IncomingMessage {
  return { socket: { remoteAddress: peer }, headers: forwarded === undefined ? {} : { "x-forwarded-for": forwarded } } as unknown as IncomingMessage;
}

test("detrás del proxy (red privada) usa la IP que añade el proxy", () => {
  assert.equal(clientAddress(fake("172.18.0.5", "88.12.34.56")), "88.12.34.56");
  assert.equal(clientAddress(fake("::ffff:10.0.0.3", "88.12.34.56")), "88.12.34.56");
});

test("una IP falseada por el cliente antes del proxy no cuenta: se toma la última", () => {
  assert.equal(clientAddress(fake("172.18.0.5", "1.2.3.4, 88.12.34.56")), "88.12.34.56");
});

test("conexión directa desde Internet: la cabecera se ignora", () => {
  assert.equal(clientAddress(fake("203.0.113.9", "1.2.3.4")), "203.0.113.9");
});

test("cabecera inválida o ausente: se usa la conexión", () => {
  assert.equal(clientAddress(fake("172.18.0.5", "no-es-una-ip")), "172.18.0.5");
  assert.equal(clientAddress(fake("172.18.0.5")), "172.18.0.5");
});
