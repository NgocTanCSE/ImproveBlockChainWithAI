#!/usr/bin/env bash
# Compile web/styles.css with the standalone Tailwind CLI.
#
# The Rust port does not use Node: Tailwind is only the CSS compiler, fetched
# as a pinned static binary (no npm, no JS runtime in the image).
set -euo pipefail

cd "$(dirname "$0")"

VERSION="${TAILWIND_VERSION:-3.4.17}"
BIN="${TAILWIND_BIN:-$PWD/.tailwindcss}"

if [ ! -x "$BIN" ]; then
    curl -fsSL \
        "https://github.com/tailwindlabs/tailwindcss/releases/download/v${VERSION}/tailwindcss-linux-x64" \
        -o "$BIN"
    chmod +x "$BIN"
fi

"$BIN" -c tailwind.config.js -i styles.css -o styles.generated.css --minify
