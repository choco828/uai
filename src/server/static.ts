import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { ServerResponse } from "node:http";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf"
};

export function isSafePath(root: string, relativePath: string): boolean {
  /* v8 ignore next */
  if (relativePath.split(/[\\/]/).includes("..")) return false;
  let decoded: string;
  try { decoded = decodeURIComponent(relativePath); } catch { return false; }
  if (decoded.split(/[\\/]/).includes("..")) return false;
  const resolvedRoot = resolve(root);
  const resolved = resolve(resolvedRoot, decoded.replace(/^[/\\]+/, ""));
  return resolved === resolvedRoot || resolved.startsWith(`${resolvedRoot}${sep}`);
}

export async function serveStaticFile(response: ServerResponse, root: string, relativePath: string, headers: Record<string, string> = {}): Promise<boolean> {
  if (!isSafePath(root, relativePath)) {
    response.writeHead(403);
    response.end("禁止されたパスです");
    return true;
  }
  let decoded: string;
  try { decoded = decodeURIComponent(relativePath); } catch {
    response.writeHead(403);
    response.end("禁止されたパスです");
    return true;
  }
  const file = resolve(root, decoded.replace(/^[/\\]+/, ""));
  try {
    const info = await stat(file);
    if (!info.isFile()) return false;
  } catch {
    return false;
  }
  response.writeHead(200, { "content-type": MIME[extname(file).toLowerCase()] || "application/octet-stream", ...headers });
  createReadStream(file).pipe(response);
  return true;
}
