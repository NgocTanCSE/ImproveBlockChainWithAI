#!/usr/bin/env bash
# Copyright 2026 Blockchain AI Sentinel contributors
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

set -euo pipefail

cd "$(dirname "$0")"

VERSION="${TAILWIND_VERSION:-3.4.17}"
BIN="${TAILWIND_BIN:-$PWD/.tailwindcss}"

case "$(uname -m)" in
    aarch64|arm64) ASSET="tailwindcss-linux-arm64" ;;
    *) ASSET="tailwindcss-linux-x64" ;;
esac

if [ ! -x "$BIN" ]; then
    curl -fsSL \
        "https://github.com/tailwindlabs/tailwindcss/releases/download/v${VERSION}/${ASSET}" \
        -o "$BIN"
    chmod +x "$BIN"
fi

"$BIN" -c tailwind.config.js -i styles.css -o styles.generated.css --minify
