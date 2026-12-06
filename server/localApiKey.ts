import { Router, type Request } from "express";

interface LocalApiKeyRequest {
  socket: { remoteAddress?: string; encrypted?: boolean };
  method: string;
  headers: {
    host?: string;
    origin?: string;
    "sec-fetch-site"?: string;
  };
}

let localApiKey = "";

function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const normalized = address.toLowerCase().replace(/^::ffff:/, "");
  if (normalized === "::1" || normalized === "localhost") return true;
  const octets = normalized.split(".");
  return (
    octets.length === 4 &&
    octets[0] === "127" &&
    octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255)
  );
}

function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  try {
    const hostname = new URL(`http://${hostHeader}`).hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "");
    if (hostname === "localhost" || hostname === "::1") return true;
    const octets = hostname.split(".");
    return (
      octets.length === 4 &&
      octets[0] === "127" &&
      octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255)
    );
  } catch {
    return false;
  }
}

function isSameOriginRequest(req: LocalApiKeyRequest): boolean {
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (!host || !origin || origin === "null") return false;

  try {
    const originUrl = new URL(origin);
    if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
    if (originUrl.host.toLowerCase() !== host.toLowerCase()) return false;
    if (originUrl.protocol !== (req.socket.encrypted ? "https:" : "http:")) return false;
  } catch {
    return false;
  }

  const fetchSite = req.headers["sec-fetch-site"];
  return !fetchSite || fetchSite === "same-origin";
}

export function isLocalDevelopmentRequest(req: LocalApiKeyRequest): boolean {
  const environment = (process.env.NODE_ENV || "").toLowerCase();
  return (
    environment !== "production" &&
    isLoopbackAddress(req.socket.remoteAddress) &&
    isLoopbackHost(req.headers.host)
  );
}

export function canManageLocalApiKey(req: LocalApiKeyRequest): boolean {
  return isLocalDevelopmentRequest(req) && isSameOriginRequest(req);
}

export function getLocalApiKeyForRequest(req: LocalApiKeyRequest): string {
  if (!isLocalDevelopmentRequest(req)) return "";
  if (req.method !== "GET" && !isSameOriginRequest(req)) return "";
  return localApiKey;
}

export function isLocalApiKeyConfiguredForRequest(
  req: LocalApiKeyRequest
): boolean | undefined {
  if (!isLocalDevelopmentRequest(req)) return undefined;
  return Boolean(localApiKey);
}

export function setLocalApiKeyForRequest(
  req: LocalApiKeyRequest,
  value: unknown
): boolean {
  if (!canManageLocalApiKey(req) || typeof value !== "string") return false;
  const key = value.trim();
  if (!key || key.length > 4096) return false;
  localApiKey = key;
  return true;
}

export function clearLocalApiKeyForRequest(req: LocalApiKeyRequest): boolean {
  if (!canManageLocalApiKey(req)) return false;
  localApiKey = "";
  return true;
}

export function resetLocalApiKeyForTests(): void {
  localApiKey = "";
}

export function createLocalApiKeyRouter() {
  const router = Router();

  router.post("/api/local-settings/api-key", (req: Request, res) => {
    if (!canManageLocalApiKey(req)) {
      res.status(403).json({
        code: "LOCAL_KEY_UNAVAILABLE",
        error: "Локальный ключ доступен только из same-origin приложения на этом компьютере.",
      });
      return;
    }

    const body = req.body as { apiKey?: unknown } | null;
    if (!setLocalApiKeyForRequest(req, body?.apiKey)) {
      res.status(400).json({
        code: "INVALID_LOCAL_API_KEY",
        error: "Введите непустой API-ключ длиной не более 4096 символов.",
      });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ configured: true });
  });

  router.delete("/api/local-settings/api-key", (req: Request, res) => {
    if (!canManageLocalApiKey(req)) {
      res.status(403).json({
        code: "LOCAL_KEY_UNAVAILABLE",
        error: "Локальный ключ доступен только из same-origin приложения на этом компьютере.",
      });
      return;
    }
    clearLocalApiKeyForRequest(req);
    res.setHeader("Cache-Control", "no-store");
    res.json({ configured: false });
  });

  return router;
}
