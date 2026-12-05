FROM rust:1.100-slim AS rust-builder
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
COPY api/gateway/ /app/gateway/
COPY api/event-service/ /app/event-service/
COPY web/ /app/web/
ENV CARGO_HOME=/usr/local/cargo
RUN cargo build --release --manifest-path /app/gateway/Cargo.toml \
     && cargo build --release --manifest-path /app/event-service/Cargo.toml \
     && ls -la /app/gateway/target/release/gateway /app/event-service/target/release/event-service
RUN rustup target add wasm32-unknown-unknown
ARG TRUNK_VERSION=0.22.2
RUN curl -fsSL "https://github.com/trunk-rs/trunk/releases/download/v${TRUNK_VERSION}/trunk-x86_64-unknown-linux-gnu.tar.gz" \
    | tar -xz -C /usr/local/bin trunk \
    && trunk --version
RUN cd /app/web && ./build_css.sh
RUN cargo build --release -p server --manifest-path /app/web/Cargo.toml
RUN cd /app/web/ui && trunk build --release --dist /app/web/dist --public-url /

FROM python:3.11-slim AS runtime

RUN apt-get update && apt-get install --no-install-recommends -y \
   gcc libpq-dev curl \
   && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt ./backend/
RUN pip install --no-cache-dir -r ./backend/requirements.txt

RUN set -x; \
    curl -fsSL https://getfoundry.sh/install -o /tmp/fu.sh && \
    bash /tmp/fu.sh && \
    "$HOME/.foundry/bin/foundryup" && \
    install -D "$HOME/.foundry/bin/anvil" /usr/local/bin/anvil && \
    anvil --version && \
    rm -f /tmp/fu.sh || \
    echo "WARN: Anvil install skipped — on-chain (/trace, STEP 7.5/8) stays disabled; DB-only+seeded mode runs."

COPY backend/ ./backend/

RUN mkdir -p /data

COPY ai/ ./ai/
RUN <<'EOF'
set -eux
if [ -d /app/ai ]; then
  LATEST=$(ls -d /app/ai/v_* 2>/dev/null | sort -V | tail -1 || true)
  if [ -n "$LATEST" ]; then ln -sfn "$LATEST" /app/ai/current; fi
fi
EOF

COPY --from=rust-builder /app/gateway/target/release/gateway /app/gateway/gateway
COPY --from=rust-builder /app/event-service/target/release/event-service /app/event-service/event-service

COPY scripts/ ./scripts/
COPY scenarios/ ./scenarios/

COPY --from=rust-builder /app/web/target/release/server /app/web/server
COPY --from=rust-builder /app/web/dist /app/web/dist

COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app/backend:/app
EXPOSE 3000 7860 8000
VOLUME ["/data"]

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=10 \
  CMD curl -sf http://127.0.0.1:8000/ || exit 1

CMD ["/app/entrypoint.sh"]
