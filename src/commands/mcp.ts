import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  mcpOpen,
  mcpStatus,
  mcpSnapshot,
  mcpGetInstructions,
  mcpSetInstructionStatus,
  mcpPortQueue
} from "../mcp/tools.js";
import { mcpEvaluate, mcpGetReport, mcpListScenarios, mcpSaveScenario } from "../mcp/eval-tools.js";

export async function runMcp(cwd: string = process.cwd()): Promise<void> {
  const server = new McpServer({ name: "uai", version: "0.1.0" });
  server.registerTool("uai_open", { description: "UAI サーバーを起動してブラウザを開く" }, async () => textResult(await mcpOpen(cwd)));
  server.registerTool("uai_status", { description: "UAI サーバーの状態を取得する" }, async () => textResult(await mcpStatus(cwd)));
  server.registerTool("uai_snapshot", { description: "現在のモックをスナップショットにする" }, async () => textResult(await mcpSnapshot(cwd)));
  server.registerTool("uai_get_instructions", {
    description: "人が UAI で作った修正指示を取得する。反映を始めたら in_progress、終わったら done にすること",
    inputSchema: {
      status: z.enum(["draft", "pending", "in_progress", "done", "adopted", "rejected"]).optional(),
      format: z.enum(["yaml", "json"]).optional()
    }
  }, async (args) => textResult(await mcpGetInstructions(cwd, args.status, args.format || "yaml")));
  server.registerTool("uai_set_instruction_status", {
    description: "指示の状態を pending、in_progress、done、adopted、rejected に変更する",
    inputSchema: {
      id: z.string().min(1),
      status: z.enum(["pending", "in_progress", "done", "adopted", "rejected"])
    }
  }, async (args) => textResult(await mcpSetInstructionStatus(cwd, args.id, args.status)));
  server.registerTool("uai_port_queue", { description: "移植キューを取得する" }, async () => textResult(await mcpPortQueue(cwd)));
  server.registerTool("uai_list_scenarios", { description: "保存済みの評価シナリオ一覧を取得する" }, async () => textResult(await mcpListScenarios(cwd)));
  server.registerTool("uai_save_scenario", {
    description: "評価シナリオを YAML で検証して保存する",
    inputSchema: { name: z.string(), yaml: z.string() }
  }, async (args) => textResult(await mcpSaveScenario(cwd, args.name, args.yaml)));
  server.registerTool("uai_evaluate", {
    description: "シナリオを実行して変更と UI の問題を評価する。画像が必要な場合に段階 1 を指定する",
    inputSchema: { scenario: z.string(), level: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional() }
  }, async (args) => mcpEvaluate(cwd, args.scenario, args.level ?? 0));
  server.registerTool("uai_get_report", {
    description: "保存済みの評価レポートと必要な画像を取得する",
    inputSchema: { reportId: z.string(), level: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(), detail: z.boolean().optional() }
  }, async (args) => mcpGetReport(cwd, args.reportId, args.level ?? 0, args.detail ?? false));
  await server.connect(new StdioServerTransport());
}

export function textResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    isError: false
  };
}
