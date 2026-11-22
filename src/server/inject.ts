export function injectRuntime(html: string, pane: "before" | "after"): string {
  const script = `<script src="/browser/runtime/debug-api.js"></script><script type="module" src="/browser/runtime/runtime.js" data-uai-pane="${pane}"></script>`;
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `${script}</head>`);
  return `${script}${html}`;
}
