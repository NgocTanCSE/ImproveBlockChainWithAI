# ADR-002: Fail-closed screening and JSON-web-token identity

## Status
Accepted

## Date
2026-12-02

## Context
The transfer path used to return risk 0.0 when the DB or AI failed (`_read_wallet_risk`),
`/transfers/batch` bypassed screening entirely, `AUTH_DISABLED` defaulted to true in the
code, compose file and env template, `require_admin` returned `None` instead of raising,
and case actors were taken from request payloads. For an AML layer, all four are
fail-open behaviours.

## Decision
- One `screen_transfer()` used by `/send`, `/send-with-warning`, `/transfer/protected`
  and `/transfers/batch`.
- Any failure reading blacklist/risk raises HTTP 503 and writes no transaction.
- Wallet scans require a loadable model artifact. If `MLRiskPredictor.health()`
  reports `available=false`, `/scan` and `/scan/batch` refuse to score (503)
  instead of silently returning heuristic-only numbers.
- The API is authenticated by default: a request without a bearer token gets 401, and a
  non-admin caller on an admin route gets 403. `AUTH_DISABLED=true` is accepted only in
  dev/local/test.
- The console has **no browser login**. The axum tier authenticates to FastAPI with a
  service identity (`SERVICE_USERNAME` / `SERVICE_PASSWORD`) and attaches the bearer
  token on the way to the API. The browser never receives or stores a token, and a
  client-supplied `Authorization` header cannot override the service identity.
- JWT secret comes from the environment; there is no hardcoded fallback.
- Actors for audit and case decisions come from the authenticated principal, never from
  the payload.
- `CONFIRM_FRAUD` requires two different people (four-eyes).

## Alternatives Considered

### Keep the demo bypass behind a single env flag
Rejected. A single flag that disables every check is exactly what gets left on in a
demo that becomes a pilot. The flag still exists for local tests, but it is refused in
production and is not the default.

### Trust `X-Org-Id` for tenant scoping
Rejected. The header is client-controlled; tenant scope must come from the token, with
the header accepted only when it matches the principal or the principal is an admin.

## Consequences
- No login page or user bootstrap is needed for the console; the service identity is
  provisioned from the environment on startup (a per-boot random password when unset).
- Rotating `SERVICE_PASSWORD` is a restart, not a user-facing migration.
- Batch requests are capped at 100 items and are all-or-nothing.
- Audit becomes evidence rather than a mutable log: append-only trigger plus hash chain.
