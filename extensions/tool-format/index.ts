import type { ExtensionAPI, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { highlightCode } from "@earendil-works/pi-coding-agent";
import { formatSource, MAX_SOURCE_BYTES } from "./format.mjs";

type Row = {
  source: string;
  formatted: string;
  started: boolean;
  invalidate: () => void;
};

export default function displayFormat(pi: ExtensionAPI) {
  let enabled = true;
  let queue = Promise.resolve();
  // キャッシュの寿命をツール行に合わせる。履歴が多くても古い行を整形対象から外さない。
  let rows = new WeakMap<object, Row>();
  const liveRows = new Set<WeakRef<Row>>();
  const reset = () => {
    rows = new WeakMap();
    liveRows.clear();
  };
  pi.on("session_start", reset);
  pi.on("session_shutdown", reset);

  pi.registerCommand("tool-format", {
    description: "ツールの表示だけを整形する: on / raw（off）",
    handler: async (args, ctx) => {
      const mode = args.trim();
      if (mode && !["on", "off", "raw"].includes(mode)) {
        ctx.ui.notify("使い方: /tool-format [on|raw|off]", "warning");
        return;
      }
      enabled = mode ? mode === "on" : !enabled;
      for (const ref of liveRows) {
        const row = ref.deref();
        if (row) row.invalidate();
        else liveRows.delete(ref);
      }
      ctx.ui.notify(enabled ? "ツール表示: 整形（実行内容は変更しません）" : "ツール表示: 原文", "info");
    },
  });

  pi.registerToolRenderer((toolName, next) => {
    const base = next();
    if ((toolName !== "bash" && toolName !== "codemode") || !base?.renderCall) return base;
    const renderCall = base.renderCall;
    const field = toolName === "bash" ? "command" : "code";
    const decorated: ToolRenderers = {
      ...base,
      renderCall(args, theme, context) {
        const input = args as Record<string, unknown> | undefined;
        const source = input?.[field];
        // Pi の履歴再描画では argsComplete が立たない。確定済みの結果も完了とみなす。
        if (typeof source !== "string" || (!context.argsComplete && context.isPartial) || !enabled) {
          return renderCall(args, theme, context);
        }
        let row = rows.get(context.state);
        if (!row || row.source !== source) {
          row = { source, formatted: source, started: false, invalidate: context.invalidate };
          rows.set(context.state, row);
          liveRows.add(new WeakRef(row));
        }
        row.invalidate = context.invalidate;
        if (!row.started) {
          row.started = true;
          const current = row;
          const state = context.state;
          // 整形を直列化し、大量の shfmt プロセスを同時起動しない。
          queue = queue.then(async () => {
            if (rows.get(state) !== current) return;
            const formatted = await formatSource(toolName, source);
            if (rows.get(state) !== current) return;
            current.formatted = formatted;
            current.invalidate();
          }).catch(() => {});
        }
        const display = toolName === "bash" && Buffer.byteLength(row.formatted, "utf8") <= MAX_SOURCE_BYTES
          ? highlightCode(row.formatted, "bash").join("\n")
          : row.formatted;
        // 引数も context.args も変更しない。描画先にのみコピーを渡す。
        // 元の描画器を使うので、折りたたみ・タイマー・結果表示の挙動は維持される。
        return renderCall({ ...input, [field]: display }, theme, context);
      },
    };
    return decorated;
  });
}
