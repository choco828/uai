export type UaiTarget = "unity-ugui" | "unity-uitk" | "compose" | "web";

export function getConventions(target: UaiTarget): string {
  const sections: Record<UaiTarget, string> = {
    "unity-ugui": "## レイアウト対応\n- `display:flex; flex-direction:column` ⇔ VerticalLayoutGroup\n- row（横並び） ⇔ HorizontalLayoutGroup\n- `gap` ⇔ spacing\n- `padding` ⇔ padding\n- 絶対配置 ⇔ RectTransform のアンカー\n\n## target の書式\n`data-uai-target` は GameObject の階層パスです。",
    "unity-uitk": "## レイアウト対応\nCSS と USS をほぼそのまま対応させます。\n\n## target の書式\n`data-uai-target` は UXML の `name` です。",
    compose: "## レイアウト対応\n- column ⇔ Column\n- row ⇔ Row\n- `gap` ⇔ `Arrangement.spacedBy`\n- `padding` ⇔ `Modifier.padding`\n\n## target の書式\n`data-uai-target` は `File.kt#Composable` です。",
    web: "## レイアウト対応\nWeb のコンポーネント構造を元に移植します。\n\n## target の書式\n`data-uai-target` はコンポーネントのファイルパスです。"
  };
  return `# UAI モックの約束事\n\n${sections[target]}

## 共通
- アニメーションは CSS または Web Animations API だけを使います。
- \`transition-timing-function\` には \`tokens.css\` のイージング変数を使います。

## デバッグ用ミニウィンドウ
\`\`\`js
const panel = uai.panel("ダメージ演出");
panel.button("ダメージを与える", () => playDamage());
panel.slider("揺れの強さ", { min: 0, max: 30, step: 1, value: 8, unit: "px" }, (v) => {
  document.documentElement.style.setProperty("--shake", v + "px");
});
panel.toggle("スローモーション", false, (on) => { /* ... */ });
\`\`\`
- 演出の確認用ボタンや、調整したい数値（揺れの強さ、時間など）はミニウィンドウに出す。
- 数値は CSS 変数かモック内の変数に入れ、スライダーから書き換える。
- 人が調整した値は \`uai_get_debug_values\`（CLIでは \`uai debug-values\`）で読み、実アプリへ移植する。
`;
}
