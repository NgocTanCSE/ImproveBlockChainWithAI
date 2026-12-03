# Backend — FastAPI service

## Layout

```
backend/
├── app/
│   ├── main.py                 # FastAPI app and route registration
│   ├── auth.py                 # JWT auth, registration, bootstrap admin
│   ├── audit.py                # append-only hash-chained audit trail
│   ├── case_management.py      # case workflow (four-eyes for FRAUD)
│   ├── phase3_governance.py    # policy rules, notifications
│   ├── phase4_reporting.py     # compliance reporting and evidence export
│   ├── wallet_intelligence.py  # risk scan, history, network graph
│   ├── admin_diagnostics.py    # diagnostics logging
│   ├── core/                   # config, database, schema ensure
│   ├── models/                 # SQLAlchemy ORM models
│   └── services/               # persistence, rate limiting, stress harness
├── tests/                      # pytest suite (needs PostgreSQL)
└── requirements.txt
```

This is a single monolith: one FastAPI process serves every route. Older docs that
describe a 14-container microservice split were aspirational and have been removed;
there is no `services/` directory in this repository.

## Run

```bash
pip install -r backend/requirements.txt
export DATABASE_URL=postgresql://blockchain:blockchain_main@localhost:5432/blockchain_main
export JWT_SECRET_KEY="$(python -c 'import secrets;print(secrets.token_urlsafe(48))')"
uvicorn app.main:app --port 8000
```

`AUTH_DISABLED` defaults to `false`. It may only be set to `true` when
`ENVIRONMENT` is `dev`, `local` or `test`; the app refuses to start otherwise.
`JWT_SECRET_KEY` is required outside those environments.

Create the first admin once, while the users table is empty:

```bash
ENABLE_BOOTSTRAP_ADMIN=1 uvicorn app.main:app --port 8000
curl -X POST http://localhost:8000/auth/bootstrap-admin \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","email":"admin@example.com","password":"ChangeMe123!"}'
```

Turn `ENABLE_BOOTSTRAP_ADMIN` off afterwards.

## Authentication model

- `require_auth` returns 401 without a valid bearer token.
- `require_admin` returns 401 without a token and 403 for a non-admin role.
- Public registration always creates role `user`; a `role` field in the payload is
  rejected.
- Tenant scope comes from the token. `X-Org-Id` is honoured only when it matches the
  caller's organization or the caller is an admin.

## Transfer screening

`screen_transfer()` is shared by `/send`, `/send-with-warning`,
`/transfer/protected` and `/transfers/batch`. A database failure while reading
blacklist or risk raises 503 and writes no transaction. Batch requests are capped
at 100 items and apply all-or-nothing.

## Audit trail

`audit_logs` is append-only: a PostgreSQL trigger rejects `UPDATE` and `DELETE`, and
each row commits to the previous row with
`hash = sha256(prev_hash | seq | canonical_payload)`. Configure
`AUDIT_SIGNING_KEY` to add an HMAC-SHA256 signature per row.

```bash
PYTHONPATH=backend:. python scripts/verify_audit.py
```

## AI scoring

The ML model is a synthetic-data benchmark and is documented in
`ai/model_card.md`. It runs in `shadow` mode by default: its score is displayed but
does not change the risk score or block a transfer. `ML_SCORING_MODE=live` only
takes effect when the model's non-leak validation clears the configured minimum.

External LLM calls are opt-in. Configuring `CLOUDFLARE_API_TOKEN` and
`CF_ACCOUNT_ID` is not enough; `ALLOW_EXTERNAL_LLM=1` is also required. Leave it
unset to keep the deployment offline.

## Testing

```bash
# Needs a reachable PostgreSQL (see TEST_DATABASE_URL in tests/conftest.py)
PYTHONPATH=backend:. pytest backend/tests -q

# Model, repository and documentation contract tests
PYTHONPATH=. pytest tests ai/tests -q
```

## Reading order

- [Wallet intelligence](../docs/wallet-intelligence.md)
- [ADR-001 synthetic positioning](../docs/decisions/ADR-001-synthetic-benchmark-positioning.md)
- [ADR-002 fail-closed screening](../docs/decisions/ADR-002-fail-closed-screening.md)
