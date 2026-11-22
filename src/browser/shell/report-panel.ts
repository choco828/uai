import { decorateIcons, setIcon } from "./icons.js";
import type { Report } from "../../core/evaluation/types.js";
import type { PaneName, UaiMessage } from "../../shared/protocol.js";

interface ScenarioListItem { name: string; steps: number; captures: number }

export class ReportPanel {
  private currentId = "";

  constructor(private readonly toast: (message: string) => void, private readonly closeInstructions: () => void, private readonly sendTo: (pane: PaneName, message: UaiMessage) => void) {
    this.createControls();
    void this.refreshScenarios();
  }

  async refreshScenarios(): Promise<void> {
    try {
      const response = await fetch("/api/scenarios");
      if (!response.ok) throw new Error();
      const scenarios = await response.json() as ScenarioListItem[];
      const select = document.querySelector("#scenario-select") as HTMLSelectElement;
      const previous = select.value;
      select.replaceChildren();
      for (const item of scenarios) {
        const option = document.createElement("option");
        option.value = item.name;
        option.textContent = `${item.name} (${item.captures} capture)`;
        select.append(option);
      }
      select.disabled = scenarios.length === 0;
      (document.querySelector("#evaluate") as HTMLButtonElement).disabled = scenarios.length === 0;
      if (scenarios.some((item) => item.name === previous)) select.value = previous;
    } catch { this.toast("シナリオ一覧を取得できませんでした"); }
  }

  async open(id: string): Promise<void> {
    if (this.currentId === id) return;
    const previous = this.currentId;
    this.currentId = id;
    try {
      const response = await fetch(`/api/reports/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error();
      const report = await response.json() as Report;
      this.closeInstructions();
      document.querySelector("#report-panel")!.removeAttribute("hidden");
      document.body.classList.add("report-open");
      this.render(report);
      if (previous !== id) this.toast("評価レポートができました");
    } catch { this.currentId = previous; this.toast("評価レポートを取得できませんでした"); }
  }

  private createControls(): void {
    const toolbar = (document.querySelector("#toolbar-evaluation") || document.querySelector("#toolbar")) as HTMLElement;
    const controls = document.createElement("div");
    controls.className = "evaluation-controls";
    controls.innerHTML = '<select id="scenario-select" aria-label="評価シナリオ" disabled></select><button id="evaluate" type="button" data-icon="gauge" data-tip="シナリオで評価" disabled></button>';
    toolbar.append(controls);
    decorateIcons(controls);
    const panel = document.createElement("aside");
    panel.id = "report-panel";
    panel.className = "report-panel";
    panel.hidden = true;
    document.body.append(panel);
    document.querySelector("#evaluate")?.addEventListener("click", () => { void this.evaluate(); });
    panel.addEventListener("click", (event) => {
      if ((event.target as HTMLElement).id === "report-close") this.close();
    });
  }

  private async evaluate(): Promise<void> {
    const button = document.querySelector("#evaluate") as HTMLButtonElement;
    const scenario = (document.querySelector("#scenario-select") as HTMLSelectElement).value;
    if (!scenario) return;
    button.disabled = true;
    setIcon(button, "gauge", "評価中…");
    button.classList.add("busy");
    try {
      const response = await fetch("/api/evaluate", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario, level: 1 })
      });
      const value = await response.json() as { id?: string; error?: string };
      if (!response.ok || !value.id) throw new Error(value.error || "評価できませんでした");
      await this.open(value.id);
    } catch (cause) { this.toast(cause instanceof Error ? cause.message : "評価できませんでした"); }
    finally { setIcon(button, "gauge", "シナリオで評価"); button.classList.remove("busy"); button.disabled = !(document.querySelector("#scenario-select") as HTMLSelectElement).value; }
  }

  private render(report: Report): void {
    const panel = document.querySelector("#report-panel") as HTMLElement;
    panel.replaceChildren();
    const header = document.createElement("header");
    header.className = "report-header";
    const title = document.createElement("h2"); title.textContent = `評価: ${report.scenario}`;
    const close = document.createElement("button"); close.id = "report-close"; close.type = "button"; close.textContent = "閉じる";
    header.append(title, close); panel.append(header);
    for (const capture of report.captures) panel.append(this.captureElement(report, capture));
    const footer = document.createElement("p");
    footer.className = "report-footer";
    footer.textContent = `${report.missing.length} 件の要素不足${report.timedOut ? " · 時間上限で終了" : ""}`;
    panel.append(footer);
  }

  private captureElement(report: Report, capture: Report["captures"][number]): HTMLElement {
    const section = document.createElement("section"); section.className = "report-capture";
    const heading = document.createElement("h3"); heading.textContent = capture.name; section.append(heading);
    this.appendIssueList(section, report, "newIssues", "新しく出た問題", capture.diff.newIssues, "issue-new");
    this.appendIssueList(section, report, "resolvedIssues", "解消された問題", capture.diff.resolvedIssues, "issue-resolved");
    const changes = [...capture.diff.styleChanges.map((item) => `${item.id} · ${item.property}: ${item.from || "なし"} → ${item.to || "なし"}`), ...capture.diff.boxChanges.map((item) => `${item.id} · box ${item.from.join(",")} → ${item.to.join(",")}`), ...capture.diff.textChanges.map((item) => `${item.id} · text が変わりました`), ...capture.diff.animationChanges.map((item) => `${item.id || "(不明)"} · animation ${item.property} が変わりました`), ...capture.diff.added.map((item) => `${item.id} · 追加`), ...capture.diff.removed.map((item) => `${item.id} · 削除`)];
    if (changes.length) section.append(this.textList("変化", changes, "report-change"));
    const images = document.createElement("div"); images.className = "report-images";
    images.append(this.image(report, capture, "before"), this.image(report, capture, "after"));
    section.append(images);
    return section;
  }

  private appendIssueList(section: HTMLElement, report: Report, kind: string, title: string, issues: Array<{ id: string; detail: string }>, className: string): void {
    if (!issues.length) return;
    const list = document.createElement("div"); list.className = `report-issues ${className}`;
    const heading = document.createElement("h4"); heading.textContent = title; list.append(heading);
    for (const issue of issues) {
      const row = document.createElement("div"); row.className = "report-issue";
      row.textContent = `${issue.id}: ${issue.detail}`;
      row.addEventListener("mouseenter", () => this.sendTo("after", { source: "uai", type: "highlight", pane: "after", ids: [issue.id] }));
      row.addEventListener("mouseleave", () => this.sendTo("after", { source: "uai", type: "clearHighlight", pane: "after" }));
      list.append(row);
    }
    list.dataset.kind = kind;
    section.append(list);
  }

  private textList(title: string, values: string[], className: string): HTMLElement {
    const list = document.createElement("div"); list.className = `report-changes ${className}`;
    const heading = document.createElement("h4"); heading.textContent = title; list.append(heading);
    for (const value of values) { const row = document.createElement("div"); row.textContent = value; list.append(row); }
    return list;
  }

  private image(report: Report, capture: Report["captures"][number], pane: "before" | "after"): HTMLElement {
    const figure = document.createElement("figure");
    const caption = document.createElement("figcaption"); caption.textContent = pane === "before" ? "変更前" : "変更後";
    const image = document.createElement("img"); image.alt = `${capture.name} ${caption.textContent}`;
    const crop = pane === "before" ? capture.images.cropBefore : capture.images.cropAfter;
    image.src = `/reports/${encodeURIComponent(report.id)}/${encodeURIComponent(crop || capture.images[pane])}`;
    figure.append(caption, image);
    return figure;
  }

  close(): void {
    document.querySelector("#report-panel")?.setAttribute("hidden", "");
    document.body.classList.remove("report-open");
  }
}
