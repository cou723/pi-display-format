{ pkgs }:
pkgs.runCommand "pi-display-format" {} ''
  dest="$out/extensions/tool-format"
  mkdir -p "$dest/node_modules"
  cp ${./extensions/tool-format/index.ts} "$dest/index.ts"
  cp ${./extensions/tool-format/format.mjs} "$dest/format.mjs"
  substituteInPlace "$dest/format.mjs" \
    --replace-fail 'const shfmt = "shfmt";' 'const shfmt = "${pkgs.shfmt}/bin/shfmt";'
  ln -s ${pkgs.prettier}/lib/node_modules/prettier "$dest/node_modules/prettier"
  cp ${./package.json} "$out/package.json"
  cp ${./README.md} "$out/README.md"
  cp ${./LICENSE} "$out/LICENSE"
''
