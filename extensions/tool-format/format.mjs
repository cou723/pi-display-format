import { execFile } from "node:child_process";
import { format } from "prettier";

// 通常の Pi は PATH、Nix パッケージは構築時に固定した絶対パスを使う。
const shfmt = "shfmt";
export const MAX_SOURCE_BYTES = 64 * 1024;

export async function formatSource(toolName, source) {
  if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) return source;
  try {
    if (toolName === "codemode") {
      return (await format(source, {
        parser: "babel",
        printWidth: 88,
        tabWidth: 2,
        useTabs: false,
        embeddedLanguageFormatting: "off",
      })).trimEnd();
    }
    if (toolName === "bash") {
      return await new Promise((resolve, reject) => {
        // コードは標準入力で渡し、シェル経由の実行や設定ファイルの探索をしない。
        const child = execFile(shfmt, ["-ln", "bash", "-i", "2", "-bn"], {
          encoding: "utf8",
          timeout: 1500,
          maxBuffer: 256 * 1024,
          env: { ...process.env, SHFMT_NO_EDITORCONFIG: "true" },
        }, (error, stdout) => error ? reject(error) : resolve(stdout.trimEnd()));
        child.stdin.on("error", () => {});
        child.stdin.end(source);
      });
    }
  } catch {
    // 不完全・非対応の構文や整形器の失敗は、実行や表示の妨げにしない。
  }
  return source;
}
