import { isIP } from "node:net";
import type { IncomingMessage } from "node:http";
import { AuthError } from "../auth/service.js";
import { HttpError } from "./errors.js";

export async function readJson(request: IncomingMessage, maximumBytes = 16_384): Promise<Record<string, unknown>> {
  // El guardia de acceso puede haber leído ya el cuerpo (el stream solo se lee una vez).
  const cached: unknown = Reflect.get(request, "factupapaParsedBody");
  if (cached && typeof cached === "object" && !Array.isArray(cached)) {
    if (Buffer.byteLength(JSON.stringify(cached)) > maximumBytes) throw new HttpError("payload_too_large", 413);
    return structuredClone(cached) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maximumBytes) throw new HttpError("payload_too_large", 413);
    chunks.push(buffer);
  }
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    const parsed: unknown = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new HttpError("invalid_request", 400);
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError("invalid_request", 400);
  }
}

export function bearerToken(request: IncomingMessage): string {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ") || authorization.length <= 7) {
    throw new AuthError("unauthorized", 401);
  }
  return authorization.slice(7);
}

export function requireString(body: Record<string, unknown>, field: string, maximumLength: number): string {
  const value = body[field];
  if (typeof value !== "string" || value.length < 1 || value.length > maximumLength) {
    throw new HttpError("invalid_request", 400);
  }
  return value;
}

export function requireUuid(value: string | undefined): string {
  if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError("not_found", 404);
  }
  return value.toLowerCase();
}

function isPrivatePeer(address: string): boolean {
  const value = address.replace(/^::ffff:/i, "");
  if (value === "::1" || value.startsWith("127.") || value.startsWith("10.") || value.startsWith("192.168.")) return true;
  const second = Number(value.split(".")[1]);
  if (value.startsWith("172.") && second >= 16 && second <= 31) return true;
  return /^f[cd][0-9a-f]{2}:/i.test(value);
}

/**
 * Dirección real del cliente. Detrás de Caddy (red privada de Docker) la conexión llega desde el proxy,
 * así que se usa la última dirección de X-Forwarded-For, que añade el propio proxy. Si la conexión no
 * viene de una red privada, esa cabecera la podría falsear cualquiera y se ignora.
 */
export function clientAddress(request: IncomingMessage): string {
  const peer = request.socket.remoteAddress ?? "unknown";
  if (!isPrivatePeer(peer)) return peer;
  const header = request.headers["x-forwarded-for"];
  const raw = Array.isArray(header) ? header.at(-1) : header;
  const last = raw?.split(",").at(-1)?.trim();
  return last && isIP(last) ? last : peer;
}
