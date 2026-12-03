#!/usr/bin/env bash
# Acceptance gate for the Rust frontend port: the repository must contain zero
# Next.js/React references once the migration is complete. Exits 1 while any
# legacy frontend still exists so the migration cannot be declared done early.
set -eu
cd "$(dirname "$0")/.."

fail=0
check() {
  local label="$1"; shift
  if "$@" >/dev/null 2>&1; then
    echo "PASS  $label"
  else
    echo "FAIL  $label"
    fail=1
  fi
}

# Legacy app directory must be gone.
check "frontend/ legacy tree removed" test ! -e frontend

# No React/Next/TSX sources anywhere in the served app or repo root.
check "no .tsx/.jsx files" bash -c "! find . -path ./.git -prune -o -path ./frontend -prune -o -path '*/node_modules' -prune -o -path '*/target' -prune -o \\( -name '*.tsx' -o -name '*.jsx' \\) -print | grep -q ."

# No Next.js manifests or imports.
check "no next manifests" bash -c "! grep -rIl --exclude-dir=.git --exclude-dir=target --exclude-dir=node_modules --exclude-dir=.next -E '\"next\"|next\\.config|from \"next/|next/font' . | grep -q ."

# No React packages in any manifest.
check "no react dependencies" bash -c "! grep -rIl --exclude-dir=.git --exclude-dir=target --exclude-dir=node_modules --exclude-dir=.next -E '\"react\"|\"react-dom\"|@testing-library|jest' --include='package.json' --include='package-lock.json' . | grep -q ."

# The Rust app must exist and expose the routes.
check "web app exists" test -d web/ui/src
check "web server exists" test -d web/server/src

if [ "$fail" -ne 0 ]; then
  echo
  echo "Rust frontend port is NOT complete (expected during migration waves)."
  exit 1
fi
echo
echo "Rust frontend port complete: no Next.js/React remains."
