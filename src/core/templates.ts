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
`;
}
