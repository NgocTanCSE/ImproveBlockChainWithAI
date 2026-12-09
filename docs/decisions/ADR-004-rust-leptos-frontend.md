# ADR-004: Replace the Next.js frontend with Rust + Leptos

## Status
Accepted

## Date
2026-12-04

## Context
The console was a 16k-LOC Next.js/React app (19 routes: 16 pages + 3 route
handlers) served by Node inside the application image. It duplicated the auth
cookie/Bearer exchange and proxy logic in JavaScript, pulled a large npm/jest
toolchain into the build, and kept a second runtime next to the Rust gateway and
FastAPI backend. The product direction is a single evidence-layer console, so the
frontend should ship as part of the same Rust build and expose no React/Next
runtime.

## Decision
- Port the console to **Leptos 0.7 CSR** in `web/ui` and serve the static bundle
  from a new **axum** service in `web/server`.
- The axum service owns:
  - No browser login. The tier authenticates to FastAPI with a service
    identity (`SERVICE_USERNAME` / `SERVICE_PASSWORD`) and caches the JWT.
  - `/api/*`: forward method/query/body to FastAPI with `Authorization: Bearer`
    from the service identity. A client-supplied `Authorization` header is
    ignored, and a stale `sentinel_token` cookie is stripped.
  - HTML routes: serve the SPA shell. `/` and the retired `/login` redirect to
    `/reporting/dashboard`.
  - `/healthz` and static assets (including `application/wasm`).
- The Rust gateway is the only public port: `:3000` forwards every HTTP request to
  the axum service on `:3001`. Nothing else is exposed to the host.
- Tailwind is compiled by the **standalone** CLI in `web/build_css.sh`; there is
  no Node/npm in the runtime or build image.
- Socket.io is not ported and the event-service has been deleted. Dashboard
  polling (2s) is the live-update path.
- The old `frontend/` tree is deleted in this change. `scripts/check_no_nextjs.sh`
  is the acceptance gate: no `.tsx/.jsx`, no Next imports/manifests, no React
  packages, and the Rust route surface must exist.

## Consequences
- One Rust build produces the gateway, axum web server and the WASM/JS/CSS
  bundle; the runtime image no longer installs Node/npm.
- `cargo test` covers the server contract (no login page, service Bearer
  injection, identity-override refusal, fail-closed misconfiguration, 502 on
  backend outage) and the UI library (golden fixtures, formatters, wallet
  analytics/layout). Docker E2E (`scripts/e2e_web.sh`) covers every routed page,
  the `/api` proxy and static-asset MIME types without a login step.
- The UI is CSR only. There is no SSR/streaming; first paint is the static shell.
- The visual system is a light 60/30/10 palette (paper / ink / accent orange)
  with large radii and strong entrance/hover motion, replacing the earlier dark
  CRT styling.
