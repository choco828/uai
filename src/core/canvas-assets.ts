import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getPaths } from "./paths.js";

// 参考画像の保存。.uai/canvas-assets/<sha1>.<拡張子> に置く。
export const MAX_CANVAS_ASSET_BYTES = 10 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};
const ASSET_NAME = /^[0-9a-f]{40}\.(png|jpg|webp|gif)$/;

/** content-type から拡張子を決める。対応していなければ null */
export function canvasAssetExtension(contentType: string | undefined): string | null {
  if (!contentType) return null;
  const type = contentType.split(";")[0].trim().toLowerCase();
  return EXTENSIONS[type] ?? null;
}

/** 配信してよいファイル名か(sha1 と対応する拡張子だけ) */
export function isCanvasAssetName(name: string): boolean {
  return ASSET_NAME.test(name);
}

export async function saveCanvasAsset(root: string, bytes: Uint8Array, contentType: string | undefined): Promise<{ url: string; name: string }> {
  const extension = canvasAssetExtension(contentType);
  if (!extension) throw new Error("対応していない画像の形式です(png / jpeg / webp / gif)");
  if (!bytes.length) throw new Error("画像が空です");
  if (bytes.length > MAX_CANVAS_ASSET_BYTES) throw new Error("画像が大きすぎます(10MB まで)");
  const name = `${createHash("sha1").update(bytes).digest("hex")}.${extension}`;
  const directory = getPaths(root).canvasAssets;
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, name), bytes);
  return { url: `/canvas-assets/${name}`, name };
}
