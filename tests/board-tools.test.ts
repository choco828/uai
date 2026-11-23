import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createBoard } from "../src/core/boards/store.js";
import { createInstruction } from "../src/core/instructions.js";
import { mcpBoardShow } from "../src/mcp/board-tools.js";
import { initProject } from "../src/commands/init.js";

describe("mcpBoardShow", () => {
  it("カードの未対応指示を原案に入れる", async () => {
    const root = await mkdtemp(join(tmpdir(), "uai-board-"));
    try {
      await initProject({ target: "web", agent: "generic", cwd: root });
      await writeFile(join(root, ".uai", "prototype", "index.html"), '<div data-uai-id="hp"><span>HP</span></div>');
      await createBoard(root, { name: "hpbar", target: "hp", screen: "index.html", width: 200, height: 40 });
      await createInstruction(root, {
        comment: "赤くする", pane: "after", screen: "card:hpbar:original",
        device: "pixel8", rect: [0, 0, 200, 40], elements: [], edit: {
          kind: "bucket", scope: "element", id: "hp", property: "background-color", from: "white", to: "red"
        }
      });
      const result = await mcpBoardShow(root, "hpbar") as { original: { instructions: Array<{ status: string }> } };
      expect(result.original.instructions).toHaveLength(1);
      expect(result.original.instructions[0].status).toBe("pending");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
