//! Fixed wallet used by the legacy operator surface. Values here are local
//! fixtures; the public demo notes live in the README, not in the UI.

pub const FIXTURE_WALLET_ADDRESS: &str = "0x1111111111111111111111111111111111111111";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FixtureUser {
    pub id: &'static str,
    pub username: &'static str,
    pub role: &'static str,
    pub wallet_address: &'static str,
}

pub fn fixture_user() -> FixtureUser {
    FixtureUser {
        id: "operator",
        username: "Operations Analyst",
        role: "operator",
        wallet_address: FIXTURE_WALLET_ADDRESS,
    }
}
