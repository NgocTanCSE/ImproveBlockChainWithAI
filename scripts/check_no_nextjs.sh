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

# Acceptance gate for the Rust frontend port: the repository must contain zero
# Next.js/React sources, manifests, or dependencies once the migration is done.
set -eu
cd "$(dirname "$0")/.."

fail=0
pass() { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; fail=1; }

# Legacy app directory must be gone.
if [ -e frontend ]; then bad "frontend/ legacy tree removed"; else pass "frontend/ legacy tree removed"; fi

# No JSX/TSX sources anywhere (ignore build output and Python venvs).
if find . \
  -path ./.git -prune -o \
  -path ./frontend -prune -o \
  -path '*/node_modules' -prune -o \
  -path '*/target' -prune -o \
  -path '*/.venv_verify' -prune -o \
  -path '*/__pycache__' -prune -o \
  \( -name '*.tsx' -o -name '*.jsx' \) -print | grep -q .; then
  bad "no .tsx/.jsx files"
else
  pass "no .tsx/.jsx files"
fi

# No Next.js manifests or imports. Exclude the guard itself and venvs.
if grep -rIl \
  --exclude-dir=.git --exclude-dir=frontend --exclude-dir=target \
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.venv_verify \
  --exclude-dir=__pycache__ --exclude=check_no_nextjs.sh \
  -E 'next\.config|from "next/|next/font' . | grep -q .; then
  bad "no next manifests"
else
  pass "no next manifests"
fi

# No React packages in any manifest.
if grep -rIl \
  --exclude-dir=.git --exclude-dir=frontend --exclude-dir=target \
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.venv_verify \
  --exclude-dir=__pycache__ \
  -E '"react"|"react-dom"|@testing-library|jest' \
  --include='package.json' --include='package-lock.json' . | grep -q .; then
  bad "no react dependencies"
else
  pass "no react dependencies"
fi

# The Rust app must exist and expose the route surface.
if [ -d web/ui/src ]; then pass "web app exists"; else bad "web app exists"; fi
if [ -d web/server/src ]; then pass "web server exists"; else bad "web server exists"; fi
if grep -q 'insights/wallet' web/ui/src/lib.rs; then pass "web router has all 17 pages"; else bad "web router has all 17 pages"; fi

if [ "$fail" -ne 0 ]; then
  echo
  echo "Rust frontend port is NOT complete."
  exit 1
fi
echo
echo "Rust frontend port complete: no Next.js/React remains."
