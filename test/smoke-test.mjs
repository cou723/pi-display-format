// 実際の Pi ローダー・描画器と Nix で固定した整形器を使う。モデル/API は呼ばない。
import assert from "node:assert/strict";
import { mkdtemp, writeFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripVTControlCharacters as plain } from "node:util";

const repository = fileURLToPath(new URL("../", import.meta.url));
const root = process.env.FORMAT_ROOT ?? repository;
const piDir = process.env.PI_PACKAGE_DIR ?? repository;
const moduleAt = (path) => import(pathToFileURL(join(piDir, path)));
const extensionDir = join(root, "extensions/tool-format");
const { formatSource, MAX_SOURCE_BYTES } = await import(pathToFileURL(join(extensionDir, "format.mjs")));
const source = 'const r=await tools.read({path:"日本語.md"});for(const x of [r]){text(x)}return r;';
const formatted = await formatSource("codemode", source);
assert.match(formatted, /;\nfor/);
assert.match(formatted, /\n  text\(x\);/);
assert.match(formatted, /return r;/);
const options = '// @options: {"max_output_tokens": 2000}\nreturn await tools.read({path:"a"});';
assert.ok((await formatSource("codemode", options)).startsWith(options.split("\n")[0]));
assert.equal(await formatSource("codemode", "const x=await tools."), "const x=await tools.");
const huge = "x".repeat(MAX_SOURCE_BYTES + 1);
assert.equal(await formatSource("codemode", huge), huge);

const temp = await mkdtemp(join(tmpdir(), "tool-format-test-"));
const cwd = process.cwd();
try {
  // プロジェクト側の設定・プラグインを勝手に読まない。
  await writeFile(join(temp, ".prettierrc"), '{"plugins":["DO-NOT-LOAD"],"tabWidth":8}');
  await writeFile(join(temp, ".editorconfig"), "root = true\n[*]\nindent_style = tab\nindent_size = 8\n");
  process.chdir(temp);
  assert.equal(await formatSource("codemode", source), formatted);
  const marker = join(temp, "must-not-exist");
  const shell = 'if true; then printf "%s" "$(touch ' + marker + ')"; printf done; fi';
  const prettyShell = await formatSource("bash", shell);
  assert.match(prettyShell, /then\n  printf/);
  await assert.rejects(access(marker));
  assert.equal(await formatSource("bash", "if then"), "if then");

  const { loadExtensions } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js");
  const { createBashToolDefinition } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/index.js");
  const { codemodeRenderers } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/extensions/codemode/renderer.js");
  const { theme, initTheme } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js");
  initTheme("dark");
  const { ToolExecutionComponent } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/tool-execution.js");
  const { visibleWidth, Container } = await moduleAt("node_modules/@earendil-works/pi-tui/dist/index.js");
  const { InteractiveMode } = await moduleAt("node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js");
  const loaded = await loadExtensions([join(extensionDir, "index.ts")], temp);
  assert.deepEqual(loaded.errors, []);
  const ext = loaded.extensions[0];
  assert.equal(ext.tools.size, 0, "実行ツールを再登録しない");
  assert.deepEqual([...ext.handlers.keys()].sort(), ["session_shutdown", "session_start"]);
  const resolve = ext.toolRenderers[0];
  const untouched = { renderResult() {} };
  assert.equal(resolve("read", () => untouched), untouched);
  assert.equal(resolve("codemode", () => undefined), undefined);

  const waitFor = async (predicate) => {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
      if (Date.now() > deadline) assert.fail("整形描画がタイムアウト");
      await new Promise((done) => setTimeout(done, 10));
    }
  };
  const notifications = [];
  const commandContext = { ui: { notify: (...args) => notifications.push(args) } };
  const command = ext.commands.get("tool-format");
  for (const [name, args, base] of [
    ["codemode", Object.freeze({ code: source }), codemodeRenderers],
    ["bash", Object.freeze({ command: 'if true; then printf "%s" 日本語; printf done; fi', timeout: 5 }), createBashToolDefinition(temp)],
  ]) {
    const renderers = resolve(name, () => ({
      renderCall: base.renderCall, renderResult: base.renderResult, renderShell: base.renderShell,
    }));
    assert.equal(renderers.renderResult, base.renderResult, "結果表示は元のまま");
    assert.equal(renderers.execute, undefined, "実行処理を追加しない");
    let redraws = 0;
    const state = {};
    const context = {
      args, toolCallId: name, state, argsComplete: false, executionStarted: false,
      isPartial: true, expanded: true, showImages: true, outputPad: 1, cwd: temp,
      invalidate: () => redraws++,
    };
    const readDisplay = () => {
      const component = renderers.renderCall(args, theme, context);
      context.lastComponent = component;
      return plain(component.render(100).join("\n"));
    };
    const raw = readDisplay();
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(redraws, 0, "生成途中のコードは整形しない");
    context.argsComplete = true;
    readDisplay();
    await waitFor(() => redraws > 0);
    const pretty = readDisplay();
    assert.notEqual(pretty, raw);
    assert.equal(context.args, args);
    const count = redraws;
    readDisplay();
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(redraws, count, "再描画で再整形しない");
    await command.handler("raw", commandContext);
    assert.equal(readDisplay(), raw);
    await command.handler("on", commandContext);
    assert.equal(readDisplay(), pretty);

    // 本物のツール行で、狭い幅・日本語・展開と結果描画も検査する。
    const row = new ToolExecutionComponent(name, name + "-real", args,
      { outputPad: 1 }, { ...base, ...renderers }, { requestRender() {} }, temp);
    row.setArgsComplete();
    row.markExecutionStarted();
    row.updateResult({ content: [{ type: "text", text: "original result" }], details: {}, durationMs: 10 }, false);
    for (const expanded of [false, true]) {
      row.setExpanded(expanded);
      for (const width of [30, 80, 120]) {
        assert.ok(row.render(width).every((line) => visibleWidth(line) <= width));
      }
    }
    assert.deepEqual(args, name === "codemode" ? { code: source } :
      { command: 'if true; then printf "%s" 日本語; printf done; fi', timeout: 5 });
  }
  // 実際の履歴再生経路を使う。setArgsComplete() は呼ばない。
  const savedInputs = Array.from({ length: 140 }, (_, i) => ({
    type: "toolCall", id: "saved-" + i, name: i % 2 ? "bash" : "codemode",
    arguments: Object.freeze(i % 2 ? { command: "printf one; printf two" } : { code: "const x=1;text(x);" }),
  }));
  const transcript = [
    { role: "assistant", content: savedInputs, stopReason: "toolUse" },
    ...savedInputs.map((call) => ({
      role: "toolResult", toolCallId: call.id, toolName: call.name,
      content: [{ type: "text", text: "saved result" }], details: {}, isError: false,
    })),
  ];
  const before = JSON.stringify(transcript);
  const replay = {
    pendingTools: new Map(),
    settingsManager: {
      // Pi 1.6.1 で getShowCacheMissNotices は getNotices に置き換わった。
      getNotices: () => ({ cacheMisses: false, cacheWarming: false, compactionCosts: false, reasoningDrops: false }),
      getShowImages: () => false, getImageWidthCells: () => 60,
    },
    sessionManager: { getCwd: () => temp },
    chatContainer: new Container(),
    ui: { requestRender() {} },
    outputPad: 1, toolOutputExpanded: true,
    addMessageToChat() {},
    getRegisteredToolDefinition(name) {
      const base = name === "bash" ? createBashToolDefinition(temp) : codemodeRenderers;
      return { ...base, ...resolve(name, () => base) };
    },
  };
  InteractiveMode.prototype.renderSessionItems.call(replay, transcript);
  const replayText = () => replay.chatContainer.children.map((row) => row.render(100).map((line) => plain(line).trimEnd()).join("\n"));
  await waitFor(() => replayText().every((text, i) =>
    text.includes(i % 2 ? "printf one\n" : "const x = 1;")));
  assert.equal(JSON.stringify(transcript), before, "保存済みの履歴を変更しない");
  await command.handler("raw", commandContext);
  assert.ok(replayText().every((text, i) =>
    text.includes(i % 2 ? "printf one; printf two" : "const x=1;text(x);")));
  await command.handler("on", commandContext);
  assert.ok(replayText().every((text, i) =>
    text.includes(i % 2 ? "printf one\n" : "const x = 1;")));
  loaded.runtime.invalidate();
  console.log("PASS: real Pi loader/renderers and replay of 140 saved calls, JS/shell formatting, raw toggle, caching, partial/invalid/large input, widths, frozen arguments, unchanged transcript/results, no code execution or project config loading.");
} finally {
  process.chdir(cwd);
  await rm(temp, { recursive: true, force: true });
}
