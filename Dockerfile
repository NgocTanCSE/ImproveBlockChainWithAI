# --- Stage 1: Frontend Builder ---
# Build: 2026-06-25 - removed login/register
# Build the Next.js frontend once (standalone) so the runtime image can serve it.
# NEXT_PUBLIC_* are baked here because the frontend is a Next standalone
# server.js with no host .env at runtime. NEXT_PUBLIC_SOCKET_URL is intentionally
# NOT baked: the frontend resolves the socket origin at runtime
# (window.location.origin) so it rides the single gateway port ($PORT) on HF.
FROM node:18-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_API_URL=
ENV BACKEND_URL=http://127.0.0.1:8000
# Empty (falsy) -> frontend falls back to window.location.origin (single gateway port).
ENV NEXT_PUBLIC_SOCKET_URL=""
ARG CACHEBUST=1
RUN echo "frontend cachebust ${CACHEBUST}" && npm run build

# --- Stage 2: Backend & Runtime ---
FROM python:3.11-slim AS runtime

RUN apt-get update && apt-get install --no-install-recommends -y \
  gcc libpq-dev curl \
  && curl -fsSL https://deb.nodesource.com/setup_18.x | bash - \
  && apt-get install -y nodejs \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt ./backend/
RUN pip install --no-cache-dir -r ./backend/requirements.txt

# Install Foundry/Anvil so the Space can run a LOCAL EVM node (entrypoint
# STEP 7.4) for on-chain ingestion + /trace. Best-effort: if the network install
# is unavailable the image still builds and on-chain simply stays disabled
# (graceful DB-only/seeded mode, exactly as before). HF builds have outbound
# internet (pip/npm already fetch here).
RUN set -x; \
    curl -fsSL https://getfoundry.sh/install -o /tmp/fu.sh && \
    bash /tmp/fu.sh && \
    "$HOME/.foundry/bin/foundryup" && \
    install -D "$HOME/.foundry/bin/anvil" /usr/local/bin/anvil && \
    anvil --version && \
    rm -f /tmp/fu.sh || \
    echo "WARN: Anvil install skipped — on-chain (/trace, STEP 7.5/8) stays disabled; DB-only+seeded mode runs."

COPY backend/ ./backend/
COPY database/ ./database/

# HuggingFace Spaces persists /data (SQLite volume). Ensure the directory exists
# at build time too, so the seed script + backend can write even on a fresh
# volume (the seed uses sqlite3 directly, which cannot create missing dirs).
RUN mkdir -p /data

# Copy AI package (model artifacts, feature extractors, AI router, training scripts)
COPY ai/ ./ai/
# Rebuild the model-version symlink at BUILD time. The repo's `ai/current` is an
# absolute symlink (-> /app/ai/v_...) which may be dropped by `hf upload`, leaving
# ai_engine.py unable to locate the .pkl model dir. Recreating it here guarantees
# the image has a resolvable `current` -> latest v_* version directory. No terminal needed.
# Use a heredoc with a quoted delimiter so Docker performs ZERO variable
# substitution — $LATEST, $(...) etc. reach /bin/sh unmodified (the old $$
# escape broke under BuildKit where $$ is passed literally, causing a shell
# syntax error: "Syntax error: "(" unexpected").
RUN <<'EOF'
set -eux
if [ -d /app/ai ]; then
  LATEST=$(ls -d /app/ai/v_* 2>/dev/null | sort -V | tail -1 || true)
  if [ -n "$LATEST" ]; then ln -sfn "$LATEST" /app/ai/current; fi
fi
EOF
# Copy event-service for real-time WebSocket support (Socket.io alerts)
COPY api/event-service/ /app/event-service/
COPY api/shared/ /app/shared/
COPY api/dlqHelper.js /app/dlqHelper.js
# Single-port gateway: HTTP + Socket.io WS forwarded over $PORT (HF exposes one port)
COPY api/gateway/ /app/gateway/
WORKDIR /app/event-service
RUN npm install --production --no-audit --no-fund --loglevel=error 2>&1 \
    || echo "WARN: event-service npm install failed (WebSocket alerts will be unavailable)"
WORKDIR /app
# Expose event-service dependencies to sibling /app-level modules that require()
# them (api/shared/*.js needs 'uuid'/'prom-client'; api/gateway/server.js needs
# 'http-proxy'). npm installed them only under /app/event-service/node_modules, so
# symlink a /app-level node_modules to that dir (build-time, no terminal).
RUN ln -sfn /app/event-service/node_modules /app/node_modules
# Copy operational/demo scripts (sim traffic, etc.) used by entrypoint.sh
COPY scripts/ ./scripts/

COPY --from=frontend-builder /app/frontend/public ./frontend/public
COPY --from=frontend-builder /app/frontend/.next/standalone ./frontend/
COPY --from=frontend-builder /app/frontend/.next/static ./frontend/.next/static

COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app/backend:/app
# Do NOT bake ENV PORT here. HuggingFace injects $PORT (= app_port, 7860) into the
# runtime container; the entrypoint listens on "${PORT:-7860}". A hardcoded
# ENV PORT=3000 used to WIN when HF's $PORT wasn't applied, making the gateway
# listen on 3000 while HF probes 7860 -> Space stuck on "Starting". Local
# docker-compose sets PORT=3000 explicitly instead.
EXPOSE 7860 8000
VOLUME ["/data"]

# Healthcheck hits the DB-independent root route (`GET /` -> health_check) so HF
# marks the Space ready as soon as uvicorn is up, decoupled from any transient
# SQLite-init state. Hitting /accounts here would 500 during DB init and trap the
# Space in "starting" forever. (Once DB is open, /accounts works for real.)
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=10 \
  CMD curl -sf http://127.0.0.1:8000/ || exit 1

CMD ["/app/entrypoint.sh"]
