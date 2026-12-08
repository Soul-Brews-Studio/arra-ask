# ask: cited answers over hybrid search for arra. `just` lists the recipes. The same recipe names in every plugin repo.
# ARRA_DIR: a checkout of Soul-Brews-Studio/arra-oracle-v3 with node_modules, new enough to have host.documents.retrieve.
# ARRA_PLUGINS: where `install` copies; default ~/.arra/plugins.
export ARRA_DIR := env_var_or_default("ARRA_DIR", justfile_directory() + "/../arra-oracle-v3")
plugins := env_var_or_default("ARRA_PLUGINS", env_var("HOME") + "/.arra/plugins")

default:
    @just --list

# parse the server files and the page sources, check plugin.json is JSON, and fail when a file imports arra's source
check:
    bun build --no-bundle index.ts ask-*.ts --outdir /tmp/arra-ask-check >/dev/null
    bun build --no-bundle page/*.ts page/*.tsx --outdir /tmp/arra-ask-check-page >/dev/null
    bun -e 'JSON.parse(require("fs").readFileSync("plugin.json","utf8"))'
    ! rg -n "from ['\"](@/|@tools/)" --glob '!tests/**' --glob '!scripts/**' --glob '*.{ts,tsx,mjs}' . || { echo "a plugin never imports arra's source"; exit 1; }
    @echo "ok: files parse, plugin.json is JSON, no core imports"

# hygiene, manifest, loader contract, handlers, the page bundle, and parity with the golden record of core's answers (needs ARRA_DIR)
test:
    bun test --isolate tests/

# rebuild ask.page.mjs and ask.page.css from page/ (both are committed: an install runs no build)
build-page:
    bun scripts/build-page.ts

# record tests/golden from a core that still has its own ask (see scripts/record-golden.ts; only needed to extend the scenario)
golden:
    bun scripts/record-golden.ts

# copy this checkout into arra's plugin folder (a no-op when it already is that folder); arra picks it up without a restart
install:
    #!/usr/bin/env bash
    set -euo pipefail
    dest="{{plugins}}/ask"
    if [ "$(cd "$dest" 2>/dev/null && pwd -P)" = "$(pwd -P)" ]; then echo "already installed here: $dest"; exit 0; fi
    mkdir -p "$dest"
    rsync -a --exclude .git --exclude node_modules --exclude tests --exclude scripts --exclude page --exclude .github ./ "$dest/"
    echo "installed: $dest (a copy: the loader skips a symlink that leaves the plugins folder)"

# bump the CalVer version (yy.m.d-alpha.HMM) in plugin.json and package.json; `just calver --check` only prints
calver *ARGS:
    bun scripts/calver.ts {{ARGS}}
