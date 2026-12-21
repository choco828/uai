import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { letterAt } from "../src/core/boards/letters.js";
import { findElement, replaceElement } from "../src/core/boards/html-splice.js";
import { validateVariant } from "../src/core/boards/validate.js";
import { addVariant, createBoard, deleteVariant, readBoard, readPart, updateVariant } from "../src/core/boards/store.js";
import { applyVariant } from "../src/core/boards/apply.js";
import { hostPage } from "../src/core/boards/host-page.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), "uai-board-"));
  roots.push(value);
  await mkdir(join(value, ".uai", "prototype", "sub"), { recursive: true });
  await writeFile(join(value, ".uai", "prototype", "sub", "index.html"), '<html><head><link rel="stylesheet" href="../app.css"><style>.x{}</style></head><body><div data-uai-id="hud.hpbar" class="hp"><span>HP</span></div></body></html>');
  await writeFile(join(value, ".uai", "prototype", "app.css"), "body{}");
  return value;
}

describe("案の文字", () => {
  it("Aから順番を作る", () => {
    expect(letterAt(0)).toBe("A");
    expect(letterAt(25)).toBe("Z");
    expect(letterAt(26)).toBe("AA");
    expect(letterAt(701)).toBe("ZZ");
    expect(letterAt(702)).toBe("AAA");
  });
});

describe("HTML splice", () => {
  it("入れ子・空要素・属性の >・コメントを扱う", () => {
    const html = '<!-- <div data-uai-id="x"> --><div data-uai-id="x" title="a>b"><div data-uai-id="n">N</div><img src="x"></div>';
    expect(findElement(html, "x")?.outer).toBe('<div data-uai-id="x" title="a>b"><div data-uai-id="n">N</div><img src="x"></div>');
    expect(replaceElement(html, "x", '<section data-uai-id="x">X</section>')).toContain("section");
  });
  it("script/styleの中と属性の /> を数えない", () => {
    expect(findElement('<script>const x="<div>";</script><input data-uai-id="x"/>', "x")?.outer).toBe('<input data-uai-id="x"/>');
    expect(findElement('<style>.x{}</style><br><div data-uai-id="x"><div></div></div>', "x")?.outer).toBe('<div data-uai-id="x"><div></div></div>');
  });
  it("見つからないときは例外", () => {
    expect(findElement("<div></div>", "x")).toBeNull();
    expect(() => replaceElement("<div></div>", "x", "<p>x</p>")).toThrow("見つかりません");
  });
});

describe("案の検査", () => {
  it("ルートとセレクタを検査する", () => {
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div>' })).not.toThrow();
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div><span></span>' })).toThrow("ルート");
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="other"></div>' })).toThrow("data-uai-id");
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div>', css: "[data-uai-id='hud.hpbar'] .x{}" })).not.toThrow();
    for (const css of [":root{}", "body{}", "*{}", "@import url(x);"]) expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div>', css })).toThrow();
  });
  it("mediaは再帰しkeyframesは検査しない", () => {
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div>', css: '@media (width: 1px){body{}}' })).toThrow();
    expect(() => validateVariant("hud.hpbar", { html: '<div data-uai-id="hud.hpbar"></div>', css: '@keyframes x{from{left:0}to{left:1}}' })).not.toThrow();
  });
  it("ファイルサイズを検査する", () => {
    expect(() => validateVariant("x", { html: '<div data-uai-id="x"></div>', css: " ".repeat(200 * 1024 + 1) })).toThrow("200KB");
  });
});

describe("お題と案の保存", () => {
  it("お題を作りAとBを置き消して文字を使い回さない", async () => {
    const value = await root();
    const board = await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 328, height: 24 });
    expect(board.nextIndex).toBe(0);
    const folderA = join(value, "A");
    await mkdir(folderA, { recursive: true });
    await writeFile(join(folderA, "part.html"), '<div data-uai-id="hud.hpbar">A</div>');
    await writeFile(join(folderA, "part.css"), '[data-uai-id="hud.hpbar"]{color:red}');
    expect(await addVariant(value, "hpbar", folderA, { model: "gemini", effort: "high" })).toBe("A");
    const folderB = join(value, "B");
    await mkdir(folderB, { recursive: true });
    await writeFile(join(folderB, "part.html"), '<div data-uai-id="hud.hpbar">B</div>');
    expect(await addVariant(value, "hpbar", folderB, { model: "gpt", effort: "medium" })).toBe("B");
    await updateVariant(value, "hpbar", "A", folderB, { model: "claude", effort: "low" });
    await deleteVariant(value, "hpbar", "A");
    expect(await readdir(join(value, ".uai", "boards", "hpbar", "variants"))).not.toContain("A");
  });
  it("不正な名前と検査違反は書き込まない", async () => {
    const value = await root();
    await expect(createBoard(value, { name: "Bad Name", target: "x", screen: "sub/index.html", width: 1, height: 1 })).rejects.toThrow("半角英小文字");
    const folder = join(value, "bad");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "part.html"), "<div></div>");
    await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 1, height: 1 });
    await expect(addVariant(value, "hpbar", folder, { model: "m", effort: "h" })).rejects.toThrow();
  });
  it("applyとhost-pageを動かす", async () => {
    const value = await root();
    await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 328, height: 24 });
    const folder = join(value, "variant");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "part.html"), '<div data-uai-id="hud.hpbar">B</div>');
    await writeFile(join(folder, "part.css"), '[data-uai-id="hud.hpbar"]{color:red}');
    await writeFile(join(folder, "part.js"), "window.hpbar=1");
    await addVariant(value, "hpbar", folder, { model: "gpt", effort: "medium" });
    await applyVariant(value, "hpbar", "A");
    expect((await readBoard(value, "hpbar")).appliedLetter).toBe("A");
    const screen = await readFile(join(value, ".uai", "prototype", "sub", "index.html"), "utf8");
    expect(screen).toContain("B");
    expect(screen.match(/data-uai-part="hpbar"/g)).toHaveLength(2);
    expect(await readFile(join(value, ".uai", "prototype", "uai-parts", "hpbar.css"), "utf8")).toContain("color:red");
    const host = await hostPage(value, "hpbar", "A");
    expect(host).toContain("/pane/after/");
    expect(host).toContain("card-runtime.js");
    expect(host.lastIndexOf("part.js")).toBeGreaterThan(host.indexOf("card-runtime.js"));
    await deleteVariant(value, "hpbar", "A");
    expect((await readBoard(value, "hpbar")).appliedLetter).toBeUndefined();
  });
  it("複数の AI が同時に案を置いても、文字がぶつからない", async () => {
    const value = await root();
    await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 328, height: 24 });
    const folders = await Promise.all(Array.from({ length: 6 }, async (_, index) => {
      const folder = join(value, `p${index}`);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "part.html"), `<div data-uai-id="hud.hpbar">${index}</div>`);
      return folder;
    }));
    const letters = await Promise.all(folders.map((folder, index) => addVariant(value, "hpbar", folder, { model: `m${index}`, effort: "high" })));
    expect([...letters].sort()).toEqual(["A", "B", "C", "D", "E", "F"]);
    const board = await readBoard(value, "hpbar");
    expect(board.variants).toHaveLength(6);
    expect(board.nextIndex).toBe(6);
    const texts = await Promise.all(letters.map((letter) => readPart(value, "hpbar", letter).then((part) => part.html)));
    expect(new Set(texts).size).toBe(6);
  });
  it("文字の検査で、フォルダの外を消せない", async () => {
    const value = await root();
    await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 1, height: 1 });
    await expect(deleteVariant(value, "hpbar", "../../prototype")).rejects.toThrow("案の文字");
    await expect(deleteVariant(value, "hpbar", "Z")).rejects.toThrow("案が見つかりません");
    await expect(updateVariant(value, "hpbar", "../x", null, { adopted: true })).rejects.toThrow("案の文字");
    expect(await readFile(join(value, ".uai", "prototype", "app.css"), "utf8")).toBe("body{}");
  });
  it("ファイルを置き換えると updatedAt が付き、書き込み済みの CSS はカードに読まない", async () => {
    const value = await root();
    await createBoard(value, { name: "hpbar", target: "hud.hpbar", screen: "sub/index.html", width: 1, height: 1 });
    const folder = join(value, "v");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "part.html"), '<div data-uai-id="hud.hpbar">v</div>');
    await addVariant(value, "hpbar", folder, { model: "m", effort: "e" });
    expect((await readBoard(value, "hpbar")).variants[0].updatedAt).toBeUndefined();
    await updateVariant(value, "hpbar", "A", folder, {});
    expect((await readBoard(value, "hpbar")).variants[0].updatedAt).toBeTruthy();
    await applyVariant(value, "hpbar", "A");
    expect(await hostPage(value, "hpbar", "A")).not.toContain("uai-parts/hpbar.css");
  });
});
