# --- Stage 1: Frontend Builder ---
# Build: 2026-06-25 - removed login/register
FROM node:18-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ENV NEXT_TELEMETRY_DISABLED=1
ENV BACKEND_URL=http://127.0.0.1:8000
# NEXT_PUBLIC_SOCKET_URL is baked at build time (gitignored .env is absent on the
# HF clone), so the frontend client connects to the in-container event-service WS.
ENV NEXT_PUBLIC_SOCKET_URL=http://127.0.0.1:3007
RUN npm run build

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

COPY backend/ ./backend/
COPY database/ ./database/

# Copy AI package (model artifacts, feature extractors, AI router, training scripts)
COPY ai/ ./ai/
# Copy event-service for real-time WebSocket support (Socket.io alerts)
COPY api/event-service/ /app/event-service/
COPY api/shared/ /app/shared/
COPY api/dlqHelper.js /app/dlqHelper.js
WORKDIR /app/event-service
RUN npm install --production 2>&1 || echo "npm install for event-service failed (WebSocket will be unavailable)"
WORKDIR /app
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
ENV PORT=7860

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD curl -f http://127.0.0.1:8000/ || exit 1

CMD ["/app/entrypoint.sh"]
