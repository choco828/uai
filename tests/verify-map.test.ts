import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { verifyMapping, summarizeMapping } from "../src/core/porting/verify-map.js";
import { scanFiles } from "../src/core/porting/scanners/files.js";

const roots: string[] = [];
async function project(target: typeof DEFAULT_CONFIG.target): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-map-")); roots.push(root);
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeConfig(root, { ...DEFAULT_CONFIG, target });
  return root;
}
async function proto(root: string, html: string): Promise<void> { await writeFile(join(root, ".uai", "prototype", "index.html"), html); }

afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("verifyMapping", () => {
  it("UGUI の階層パスを検証し、missing、ambiguous、重複 ID、葉の noTarget を報告する", async () => {
    const root = await project("unity-ugui");
    const prefab = `--- !u!1 &1\nGameObject:\n  m_Name: Canvas\n--- !u!224 &2\nRectTransform:\n  m_GameObject: {fileID: 1}\n  m_Father: {fileID: 0}\n--- !u!1 &3\nGameObject:\n  m_Name: Header\n--- !u!224 &4\nRectTransform:\n  m_GameObject: {fileID: 3}\n  m_Father: {fileID: 2}\n--- !u!1 &5\nGameObject:\n  m_Name: TitleText\n--- !u!4 &6\nTransform:\n  m_GameObject: {fileID: 5}\n  m_Father: {fileID: 4}\n`;
    await mkdir(join(root, "Assets"), { recursive: true });
    await writeFile(join(root, "Assets", "a.prefab"), prefab);
    await writeFile(join(root, "Assets", "b.prefab"), prefab.replaceAll("TitleText", "Duplicate"));
    await proto(root, '<main data-uai-id="container"><span data-uai-id="ok" data-uai-target="Canvas/Header/TitleText"></span><span data-uai-id="missing" data-uai-target="Canvas/Nope"></span><span data-uai-id="ambiguous" data-uai-target="Canvas"></span><i data-uai-id="same"></i><b data-uai-id="same"></b></main>');
    const report = await verifyMapping(root);
    expect(report.mappings.find((item) => item.id === "ok")?.status).toBe("ok");
    expect(report.mappings.find((item) => item.id === "ambiguous")?.status).toBe("ambiguous");
    expect(report.mappings.find((item) => item.id === "missing")?.status).toBe("missing");
    expect(report.duplicateIds).toEqual([{ page: "index.html", id: "same" }]);
    expect(report.noTarget).toEqual([{ page: "index.html", id: "same" }, { page: "index.html", id: "same" }]);
    expect(summarizeMapping(report)).toContain("重複 ID");
    expect(summarizeMapping(report)).toContain("複数候補");
  });

  it("UXML の name が一意かどうかを検証する", async () => {
    const root = await project("unity-uitk");
    await mkdir(join(root, "Assets"), { recursive: true });
    await writeFile(join(root, "Assets", "panel.uxml"), '<ui:Label name="Title" />');
    await writeFile(join(root, "Assets", "copy.uxml"), '<ui:Label name="Repeat" /><ui:Button name="Repeat" />');
    await proto(root, '<div data-uai-id="one" data-uai-target="Title"></div><div data-uai-id="many" data-uai-target="Repeat"></div>');
    const report = await verifyMapping(root);
    expect(report.mappings.map((item) => item.status)).toEqual(["ok", "ambiguous"]);
  });

  it("Compose のファイル名と Composable 関数を検証する", async () => {
    const root = await project("compose");
    await mkdir(join(root, "app"), { recursive: true }); await mkdir(join(root, "other"), { recursive: true });
    await writeFile(join(root, "app", "Card.kt"), "@Composable fun Card() {}");
    await writeFile(join(root, "other", "Card.kt"), "@Composable fun Card() {}");
    await proto(root, '<div data-uai-id="ambiguous" data-uai-target="Card.kt#Card"></div><div data-uai-id="missing" data-uai-target="Gone.kt"></div>');
    const report = await verifyMapping(root);
    expect(report.mappings.map((item) => item.status)).toEqual(["ambiguous", "missing"]);
  });

  it("Web の相対ファイルと名前付き export を検証する", async () => {
    const root = await project("web");
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src", "Card.tsx"), "export function Card() {}\nexport { Card as CardAlias };");
    await proto(root, '<div data-uai-id="ok" data-uai-target="src/Card.tsx#Card"></div><div data-uai-id="missing" data-uai-target="src/Card.tsx#Other"></div><div data-uai-id="path" data-uai-target="../secret.ts"></div>');
    const report = await verifyMapping(root);
    expect(report.mappings.map((item) => item.status)).toEqual(["ok", "missing", "missing"]);
    expect(report.mappings[2].detail).toContain("プロジェクト外");
  });

  it("prototype の子孫 ID を持つコンテナだけを noTarget から除く", async () => {
    const root = await project("web");
    await proto(root, '<div data-uai-id="parent"><section><b data-uai-id="child" data-uai-target="index.html"></b></section></div><p data-uai-id="leaf"></p>');
    const report = await verifyMapping(root);
    expect(report.noTarget).toEqual([{ page: "index.html", id: "leaf" }]);
  });

  it("プロジェクト走査では除外フォルダを読まない", async () => {
    const root = await project("web");
    await mkdir(join(root, "node_modules", "bad"), { recursive: true });
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "node_modules", "bad", "Skip.kt"), "x"); await writeFile(join(root, "src", "Take.kt"), "x");
    const result = await scanFiles(root, [".kt"]);
    expect(result.files.map((file) => file.relative)).toEqual(["src/Take.kt"]);
    expect(result.truncated).toBe(false);
  });
});
