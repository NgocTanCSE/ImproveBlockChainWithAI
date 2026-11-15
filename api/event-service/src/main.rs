//! Real-time WebSocket alert broadcaster (socket.io server, protocol v4).
//!
//! This service replaces the old Node.js Express + socket.io event-service.
//! It exposes:
//!   * /health       - service health (socket.io layer + REST endpoints)
//!   * /ready        - ready for connections
//!   * /missed-events - recent alerts broadcast by any client
//!   * POST /new-alert - broadcast an alert to every connected dashboard client
//!   * /socket.io/*  - the socket.io protocol (browsers + M2M heartbeats)
//!
//! The socket.io layer is added as an axum tower layer: it intercepts socket.io
//! requests (long-poll + websocket upgrade) and transparently passes every
//! other request to the axum router below it. The frontend (socket.io-client)
//! works unchanged, which is why this is the heart of the machine-to-machine
//! websocket layer in this project.

use std::sync::OnceLock;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tracing::{error, info};

use axum::{extract::Json, routing::{get, post}, Router};
use socketioxide::{extract::{Data, SocketRef}, SocketIo};

/// Payload accepted by the broadcast REST endpoint. It mirrors the shape of the
/// messages that the old event-service received from RabbitMQ:
///   {chain_id, wallet_address, severity, risk_score, detected_at}
#[derive(Debug, Deserialize, Serialize, Clone)]
struct NewAlertPayload {
    chain_id: Option<String>,
    wallet_address: Option<String>,
    severity: Option<String>,
    risk_score: Option<f64>,
    detected_at: Option<String>,
    id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AlertEvent {
    chain: String,
    address: String,
    level: String,
    score: f64,
    timestamp: String,
}

/// Application state shared with the handlers (broadcast mirror).
#[derive(Clone)]
struct SharedState {
    io: SocketIo,
    missed: Arc<Mutex<Vec<AlertEvent>>>,
}

/// The state of this service is installed once at startup into a static: the
/// handler broadcasts through it (instead of relying on axum's extension
/// layer, which orders depend on the socket.io tower layer).
static STATE: OnceLock<Arc<SharedState>> = OnceLock::new();

fn now_iso() -> String {
    let dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}.{}Z", dur.as_secs(), dur.subsec_millis())
}

/// The response shape used by every REST handler (a single concrete type so
/// that `impl IntoResponse` is not needed in the signature).
type ApiJson = Json<serde_json::Value>;

/// endpoint: GET /health
async fn health() -> ApiJson {
    Json(serde_json::json!({
        "status": "ok",
        "service": "event-service",
        "socketio": true,
    }))
}

/// endpoint: GET /ready
async fn ready() -> ApiJson {
    Json(serde_json::json!({
        "status": "ready",
        "service": "event-service",
    }))
}

/// endpoint: GET /missed-events
async fn missed_events() -> ApiJson {
    let state = match STATE.get() {
        Some(s) => s,
        None => return server_unavailable(),
    };
    let missed = state.missed.lock().unwrap();
    let events: Vec<serde_json::Value> = missed
        .iter()
        .map(|a| {
            serde_json::json!({
                "chain": &a.chain,
                "address": &a.address,
                "level": &a.level,
                "score": a.score,
                "timestamp": &a.timestamp,
            })
        })
        .collect();
    Json(serde_json::json!({ "events": events }))
}

/// endpoint: POST /new-alert - broadcast to all connected dashboards
async fn new_alert(
    Json(payload): Json<NewAlertPayload>,
) -> ApiJson {
    let state = match STATE.get() {
        Some(s) => s,
        None => return server_unavailable(),
    };
    let alert = payload.to_alert();
    info!("new alert -> {} / {}", alert.chain, alert.address);

    {
        let mut missed = state.missed.lock().unwrap();
        // Keep the last 100 alerts (same limit as the old queue).
        if missed.len() >= 100 {
            missed.clear();
        }
        missed.push(alert.clone());
    }

    // Broadcast the alert to all connected dashboard clients (same semantics
    // as the old service: `new-alert` for the full alert + `new-threat` for
    // the simplified browser shape).
    tokio::spawn(async move {
        if let Err(err) = state.io.emit("new-alert", &alert).await {
            error!("broadcast new-alert failed: {}", err);
        }
        if let Err(err) = state.io.emit("new-threat", &alert).await {
            error!("broadcast new-threat failed: {}", err);
        }
    });

    Json(serde_json::json!({ "status": "ok" }))
}

fn server_unavailable() -> ApiJson {
    Json(serde_json::json!({ "error": "not ready" }))
}

impl NewAlertPayload {
    fn to_alert(&self) -> AlertEvent {
        AlertEvent {
            chain: self.chain_id.clone().unwrap_or_default(),
            address: self.wallet_address.clone().unwrap_or_default(),
            level: self.severity.clone().unwrap_or_default(),
            score: self.risk_score.unwrap_or_default(),
            timestamp: self.detected_at.clone().unwrap_or_else(|| now_iso()),
        }
    }
}

/// socket.io: / namespace
async fn on_connect(s: SocketRef) {
    let id = s.id;
    info!("socket connected: {}", id);

    s.on("join-chain", async |s: SocketRef, Data::<String>(chain)| {
        info!("{} joins chain:{}", s.id, chain);
        s.join(chain);
    });

    s.on("replay-events", async |s: SocketRef| {
        info!("{} replays events", s.id);
    });

    s.on("disconnect", async |s: SocketRef| {
        info!("socket disconnected: {}", s.id);
    });
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter("info")
        .init();

    let (layer, io) = SocketIo::new_layer();

    io.ns("/", on_connect);

    let missed = Arc::new(Mutex::new(Vec::new()));
    if STATE.set(Arc::new(SharedState {
        io,
        missed,
    })).is_err() {
        return Err("state already initialized".into());
    }

    let app = Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route("/missed-events", get(missed_events))
        .route("/new-alert", post(new_alert))
        .layer(layer);

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(3007);
    let addr = format!("0.0.0.0:{}", port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    info!("event-service listening on {}", addr);

    axum::serve(listener, app).await?;
    Ok(())
}
