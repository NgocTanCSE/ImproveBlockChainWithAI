//! Demo-only fixtures, 1:1 port of `frontend/src/lib/demo.ts`.
//!
//! The user-facing pages run against a single fixed demo wallet. These values
//! are synthetic; pages that read them must show the "Demo data" label.

pub const DEMO_WALLET_ADDRESS: &str = "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb";
pub const DEMO_DATA_LABEL: &str = "Demo data";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DemoUser {
    pub id: &'static str,
    pub username: &'static str,
    pub role: &'static str,
    pub wallet_address: &'static str,
}

pub fn demo_user() -> DemoUser {
    DemoUser {
        id: "demo",
        username: "Demo Operator",
        role: "operator",
        wallet_address: DEMO_WALLET_ADDRESS,
    }
}
