#!/usr/bin/env bash
# =============================================================================
#  Direct (non-CI/CD) deployment of Blockchain AI Sentinel to a Hugging Face
#  Space, using the repo-root Dockerfile (Docker SDK Space).
#
#  This is the "cách hiện tại" (manual) path — run it yourself from a checkout,
#  instead of going through the GitHub Actions workflow (.github/workflows/deploy-hf.yml).
#
#  Prereqs
#    pip install -U huggingface_hub        # provides the `hf` CLI
#    export HF_TOKEN=<your-write-token>   # generate at https://huggingface.co/settings/tokens
#  Run
#    ./scripts/deploy-hf.sh
#  Then watch: https://huggingface.co/spaces/<user>/<space>?view=deployments
# =============================================================================
set -euo pipefail

# --- Configurable via env (override freely) ----------------------------------
SPACE_ID="${SPACE_ID:-tancse2005/Detect-transferring-threat-by-AI-with-Blockchain}"
PUBLIC="${PUBLIC:-1}"      # 1 => public Space, 0 => private
SLEEP_WATCH="${SLEEP_WATCH:-0}"  # 1 => tail the build log after uploading

# --- Guard: hf CLI -----------------------------------------------------------
if ! command -v hf >/dev/null 2>&1; then
  echo "✗ 'hf' CLI not found. Install it first:"
  echo "    pip install -U huggingface_hub"
  exit 1
fi

# --- Guard: authenticated ----------------------------------------------------
if ! hf whoami >/dev/null 2>&1; then
  echo "✗ Not authenticated to Hugging Face."
  echo "  Option A (recommended):  export HF_TOKEN=<your-write-token>"
  echo "  Option B:                hf login"
  echo "  Get a token: https://huggingface.co/settings/tokens (scope: write + write to spaces)"
  exit 1
fi

AUTH_USER=$(hf whoami --as-bool 2>/dev/null | awk 'NR==1{print $1}')
echo "▶ Authenticated as: ${AUTH_USER:-unknown}"

# --- 1. Create the Space if it does not exist (idempotent) -------------------
# This is the exact missing step from the failed CI run ("Space not found").
# --exist-ok makes this a no-op when the Space already exists.
CREATE_ARGS=(repos create "$SPACE_ID" --type space --space-sdk docker --exist-ok)
if [ "$PUBLIC" = "1" ]; then
  CREATE_ARGS+=(--public)
else
  CREATE_ARGS+=(--private)
fi

echo "▶ Ensuring Space '${SPACE_ID}' exists (Docker SDK, $( [ "$PUBLIC" = "1" ] && echo public || echo private )) ..."
if hf "${CREATE_ARGS[@]}" 2>&1 | sed 's/^/  /'; then
  echo "  ✅ Space ready"
else
  # --exist-ok already handles 'already exists'; if it still failed, surface it.
  if hf whoami "$SPACE_ID" >/dev/null 2>&1; then
    echo "  ℹ️  Space already exists — continuing with upload"
  else
    echo "✗ Failed to create/locate Space. Check your token & org quota."
    exit 1
  fi
fi

# --- 2. Upload the project (respects .gitignore + .huggingfaceignore) -------
echo "▶ Uploading project files to Space ..."
hf upload "$SPACE_ID" . \
  --repo-type space \
  --commit-message "chore: deploy Blockchain AI Sentinel (Docker Space) — direct/manual push" \
  --commit-description "Built from repo-root Dockerfile. Single-port gateway on \${PORT} (HF default 7860): HTTP -> Next.js(:3001), Socket.io WS /socket.io -> event-service(:3007); backend + workers co-located in-container." \
  --exclude "**/.git/**"

echo
echo "✅ Upload committed. Hugging Face will now build the Docker image."
echo "   • Build log: https://huggingface.co/spaces/${SPACE_ID}?view=deployments"
echo "   • Live app:   https://${SPACE_ID#*/}.hf.space"
echo
echo "⚠️  First run: configure Space secrets once (Settings → Secrets)."
echo "     Create EACH as a masked Secret so it becomes the env var the app reads:"
echo "       - JWT_SECRET_KEY   (random string, e.g. \`openssl rand -hex 32\`)"
echo "       - CLOUDFLARE_API_TOKEN   (Cloudflare Workers AI Bearer token, scope Account.AI_Tokens)"
echo "       - CF_ACCOUNT_ID          (your Cloudflare Account ID)"
echo "       - CLOUDFLARE_MODEL       (optional; defaults to @cf/meta/llama-3.1-8b-instruct = Llama 3.1 8B)"
echo "   DATABASE_URL is auto-set to the persistent /data SQLite by backend config.py (SPACE_ID)."
echo
echo "💡 Tips"
echo "   • Re-deploy after code changes:  git commit && ./scripts/deploy-hf.sh"
echo "   • Tail logs live:               hf logs ${SPACE_ID}"
echo "   • If the frontend port is wrong, set app_port: 7860 in README metadata."
echo

if [ "$SLEEP_WATCH" = "1" ]; then
  echo "▶ Tailing Space build/runtime logs (Ctrl-C to stop) …"
  hf logs "$SPACE_ID" --follow 2>/dev/null || true
fi
