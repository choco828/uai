import { cp, rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * 変更前(.uai/before)を変更後(.uai/prototype)の写しで作り直す。
 * フォルダを消しただけで画面を開くと、サーバーが作り直した直後に監視が変更前の再読み込みを起こし、
 * テストの操作とぶつかる。画面を開く前に作っておき、監視が落ち着くのを待てるようにする。
 */
export async function resetBefore(root: string): Promise<void> {
  const before = join(root, ".uai", "before");
  await rm(before, { recursive: true, force: true });
  await cp(join(root, ".uai", "prototype"), before, { recursive: true });
}
