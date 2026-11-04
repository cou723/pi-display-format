# pi-display-format

Display-only formatting for [Pi](https://pi.dev) tool calls.

The model can emit compact, single-line code. This extension formats the **copy shown in the terminal**,
without changing what runs, saved session data, tool results, or model context.

- **codemode:** Prettier formatting, with Pi's existing JavaScript highlighting.
- **bash:** shfmt formatting and Pi's Bash syntax highlighting.
- **Resumed sessions:** previously saved calls are formatted when replayed, including sessions recorded before installation.
- **Native UI:** preserves tool results, timers, folding, the editor, footer, and token-speed extensions.

## Install with Pi

Use Pi 1.4 or newer and Node.js 22.19 or newer. The regression tests target Pi 1.4.

```sh
# Try for one invocation, without adding it to settings:
pi -e git:github.com/cou723/pi-display-format

# Or register it for future invocations:
pi install git:github.com/cou723/pi-display-format
```

Pi installs the pinned Prettier dependency. For Bash formatting, install
[shfmt](https://github.com/mvdan/sh) separately and put it on PATH
(for example, `brew install shfmt` on macOS).
If shfmt is missing or fails, Bash remains unformatted; tool execution is unaffected.
There are no runtime downloads or remote formatting services.

For a reproducible installation, append `@<commit>` to the Git source.

## Install with Nix

The flake exports a complete Pi package on Linux and macOS.
Both Prettier and shfmt are supplied by the locked nixpkgs input.
The package contains its private Prettier module and an absolute shfmt path;
it does not require PATH changes, npm installation, or another copy of the Pi SDK.

```sh
nix build github:cou723/pi-display-format
pi -e ./result
```

In a Nix configuration, the package can also be built using the caller's locked nixpkgs:

```nix
displayFormat = import (displayFormatSource + "/package.nix") { inherit pkgs; };
```

Here `displayFormatSource` must be a source fixed to a revision and hash.
Load the complete package with `-e`, or deploy its `extensions/tool-format` directory
to `~/.pi/agent/extensions/tool-format` using Home Manager.
Choose one method, not both.

## Usage

Formatting is on by default. These commands affect this process only:

```text
/tool-format raw     # original source; off is an alias
/tool-format on      # formatted display
/tool-format         # toggle
```

The command retains its original name for compatibility.
Use raw mode when comparing error line numbers, which refer to the **original** source.
Copying from the formatted display copies the formatted text.

While the model streams incomplete arguments, the original input remains visible.
Formatting runs asynchronously once arguments are complete, or a saved result exists.
Work is serialized and cached for the lifetime of each tool row, using weak references.
Syntax errors, unsupported syntax, and formatter failures fall back to the original source.
Inputs above 64 KiB are left untouched; shfmt has a 1.5-second timeout and 256 KiB output limit.
Project Prettier configuration/plugins and EditorConfig are not loaded.

## Scope and limitations

- Only tool-call **input displays** in the interactive TUI are formatted.
- Does not format assistant prose, tool-output JSON, or nested strings such as `node -e '...'`
  or `command: "..."` inside codemode.
- Short single-line shell blocks and long pipelines may remain on one line.
- Codemode's nested-call summary retains Pi's native rendering.
- HTML exports are not guaranteed to format, because formatting relies on asynchronous redraws.
- Other extensions replacing the same tool renderers may conflict. Do not combine with pi-pretty.
- The extension uses Pi's public renderer API and does not register execution tools or tool-call hooks.

## Development and tests

```sh
npm ci --ignore-scripts --legacy-peer-deps
npm run typecheck
npm test                       # requires shfmt on PATH

# Fully pinned test environment, no model/API calls:
nix build .#checks.x86_64-linux.default --no-link -L
```

The tests use Pi's actual extension loader, native tool rows, and session-replay code.
They cover live input, 140 saved calls without the live-only completion flag, raw toggling,
immutable arguments/transcripts, small terminal widths, Japanese text, cache reuse,
invalid/oversized input, no execution of shell snippets, and no project-config loading.

## License

MIT
