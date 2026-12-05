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
  - `POST /api/auth/login` / `POST /api/auth/logout`: exchange JSON credentials
    for the FastAPI form login, keep the token in an `HttpOnly`, `SameSite=Lax`
    cookie (no token in the browser response body).
  - `/api/*`: forward method/query/body to FastAPI and exchange the cookie for
    `Authorization: Bearer`; unauthenticated API calls get a JSON `401`.
  - HTML routes: `303 /login?next=...` when no cookie, SPA shell otherwise.
  - `/healthz` and static assets (including `application/wasm`).
- The existing Rust gateway still owns the public `:3000`; it forwards HTTP to
  the axum service on `:3001` and `/socket.io/*` to event-service on `:3007`.
- Tailwind is compiled by the **standalone** CLI in `web/build_css.sh`; there is
  no Node/npm in the runtime or build image.
- Socket.io is not ported. Dashboard polling (2s) is retained as the live-update
  path; the trade-off is already recorded in the README.
- The old `frontend/` tree is deleted in this change. `scripts/check_no_nextjs.sh`
  is the acceptance gate: no `.tsx/.jsx`, no Next imports/manifests, no React
  packages, and the Rust route surface must exist.

## Consequences
- One Rust build produces the gateway, event-service, axum web server and the
  WASM/JS/CSS bundle; the runtime image no longer installs Node/npm.
- `cargo test` covers the server contract (cookie attributes, Bearer injection,
  303/401 matrix, 502 on backend outage) and the UI library (golden fixtures,
  formatters, wallet analytics/layout). Docker E2E (`scripts/e2e_web.sh`) covers
  login, all routed pages, the `/api` proxy, static-asset MIME types and logout.
- The UI is CSR only. There is no SSR/streaming; first paint is the static shell.
- The visual system is a light 60/30/10 palette (paper / ink / accent orange)
  with large radii and strong entrance/hover motion, replacing the earlier dark
  CRT styling.
