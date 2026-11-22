import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  mcpOpen,
  mcpStatus,
  mcpCopyAfterToBefore,
  mcpCopyBeforeToAfter,
  mcpGetInstructions,
  mcpSetInstructionStatus,
  mcpPortQueue,
  mcpGetDebugValues
} from "../mcp/tools.js";
import { mcpEvaluate, mcpGetReport, mcpListScenarios, mcpSaveScenario } from "../mcp/eval-tools.js";
import { mcpCompareReal, mcpMarkPorted, mcpPortDiff, mcpVerifyMapping } from "../core/porting/mcp-tools.js";
import type { RealCompareInput } from "../core/porting/types.js";
import { mcpBoardList, mcpBoardShow, mcpVariantAdd, mcpVariantUpdate } from "../mcp/board-tools.js";

export async function runMcp(cwd: string = process.cwd()): Promise<void> {
  const server = new McpServer({ name: "uai", version: "0.1.0" });
  server.registerTool("uai_open", { description: "UAI サーバーを起動してブラウザを開く" }, async () => textResult(await mcpOpen(cwd)));
  server.registerTool("uai_status", { description: "UAI サーバーの状態を取得する。変更前と変更後のフォルダの絶対パスも返す" }, async () => textResult(await mcpStatus(cwd)));
  server.registerTool("uai_board_list", { description: "案くらべのお題一覧を取得する" }, async () => textResult(await mcpBoardList(cwd)));
  server.registerTool("uai_board_show", {
    description: "お題の対象、原案、スタイル、トークン、案、ルールを取得する",
    inputSchema: { board: z.string().min(1) }
  }, async (args) => textResult(await mcpBoardShow(cwd, args.board)));
  server.registerTool("uai_variant_add", {
    description: "案をお題に追加する。model と effort には、あなた自身のモデル名とエフォート(推論の強さ)を書く",
    inputSchema: { board: z.string().min(1), folder: z.string().min(1), model: z.string().min(1), effort: z.string().min(1) }
  }, async (args) => textResult(await mcpVariantAdd(cwd, args.board, args.folder, args.model, args.effort)));
  server.registerTool("uai_variant_update", {
    description: "案のファイルまたは model・effort を更新する。model と effort には、あなた自身のモデル名とエフォート(推論の強さ)を書く",
    inputSchema: { board: z.string().min(1), letter: z.string().min(1), folder: z.string().optional(), model: z.string().optional(), effort: z.string().optional() }
  }, async (args) => textResult(await mcpVariantUpdate(cwd, args.board, args.letter, args.folder, args.model, args.effort)));
  server.registerTool("uai_get_debug_values", { description: "UAI のデバッグ用ミニウィンドウで人が調整した値を取得する。変更前と変更後で値が違う場合は両方返す" }, async () => textResult(await mcpGetDebugValues(cwd)));
  server.registerTool("uai_copy_after_to_before", { description: "変更後(.uai/prototype)の内容で変更前(.uai/before)を置き換える。上書きされる側は .uai/backups に退避される" }, async () => textResult(await mcpCopyAfterToBefore(cwd)));
  server.registerTool("uai_copy_before_to_after", { description: "変更前(.uai/before)の内容で変更後(.uai/prototype)を置き換える(却下と同じ)。上書きされる側は .uai/backups に退避される" }, async () => textResult(await mcpCopyBeforeToAfter(cwd)));
  server.registerTool("uai_snapshot", { description: "(旧名)uai_copy_after_to_before と同じ" }, async () => textResult(await mcpCopyAfterToBefore(cwd)));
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
  server.registerTool("uai_port_queue", {
    description: "未移植の採用項目と差分の先頭 200 行を取得する",
    inputSchema: { all: z.boolean().optional() }
  }, async (args) => textResult(await mcpPortQueue(cwd, args.all ?? false)));
  server.registerTool("uai_port_diff", {
    description: "採用項目の移植差分全文を取得する",
    inputSchema: { id: z.string().min(1) }
  }, async (args) => ({ content: [{ type: "text" as const, text: await mcpPortDiff(cwd, args.id) }], isError: false }));
  server.registerTool("uai_mark_ported", {
    description: "移植が完了した項目を移植済みにする",
    inputSchema: { id: z.string().min(1), note: z.string().optional() }
  }, async (args) => textResult(await mcpMarkPorted(cwd, args.id, args.note)));
  server.registerTool("uai_verify_mapping", { description: "data-uai-target と実アプリの対応表を検証する" }, async () => ({ content: [{ type: "text" as const, text: await mcpVerifyMapping(cwd) }], isError: false }));
  server.registerTool("uai_compare_real", {
    description: "モックと実機または実アプリの画面を比較する。画像が必要なときは段階 1 を指定する",
    inputSchema: {
      screen: z.string().min(1), source: z.enum(["android", "image", "url"]), imagePath: z.string().optional(), url: z.string().optional(),
      device: z.string().optional(), crop: z.object({ top: z.number().nonnegative().optional(), bottom: z.number().nonnegative().optional() }).optional(),
      level: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional()
    }
  }, async (args) => {
    const { level = 0, ...input } = args;
    return mcpCompareReal(cwd, input as RealCompareInput, level);
  });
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
