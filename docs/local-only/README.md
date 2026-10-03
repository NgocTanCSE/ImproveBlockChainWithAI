# Local-Only Configuration

These files are used for **local Docker Compose development only**.  
They are NOT used by the Hugging Face Spaces deployment.

## What is included
- `docker-compose-local.yml` — Root compose (14 containers: frontend, 9 microservices, postgres, redis, rabbitmq, monitoring)
- `services-docker-compose-local.yml` — Services-only compose (9 containers)
- `supervisord.conf` — Alternative process manager (documented in DEPLOY_HF_FINAL.md, not used in current Dockerfile approach)
- `backend-Dockerfile.local` — Backend Python Docker image for local compose

## What to use instead (HF Spaces)
- `Dockerfile` (root) — Multi-stage build: frontend + Python + Node.js
- `entrypoint.sh` — HF startup script: seeds DB, starts uvicorn, starts event-service, starts frontend, starts scanner, starts demo traffic

## Note on Node.js microservices
On HF, the 7 Node.js microservices (auth, wallet, alert, transfer, analytics, compliance, api-gateway)
are **NOT run** — their functionality is subsumed by the FastAPI backend (main.py).

The only Node.js service that runs on HF is `event-service` (port 3007) for real-time WebSocket alerts.
