/**
 * ブラウザで開いている他のサイトから UAI の API を叩かれないようにする。
 * - Host: DNS リバインディング対策として、127.0.0.1 / localhost 以外を拒否する
 * - Origin: 状態を変えるリクエストと WebSocket は、自分のオリジンか Origin なし(CLI / MCP の fetch)だけを許可する
 */
const ALLOWED_HOSTNAMES = new Set(["127.0.0.1", "localhost"]);
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isAllowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const match = /^([^:]+):(\d+)$/.exec(host);
  if (!match) return false;
  return ALLOWED_HOSTNAMES.has(match[1]) && Number(match[2]) === port;
}

export function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && ALLOWED_HOSTNAMES.has(url.hostname) && Number(url.port) === port;
  } catch {
    return false;
  }
}

export function isRequestAllowed(method: string | undefined, host: string | undefined, origin: string | undefined, port: number): boolean {
  if (!isAllowedHost(host, port)) return false;
  if (SAFE_METHODS.has(method ?? "GET")) return true;
  return isAllowedOrigin(origin, port);
}
