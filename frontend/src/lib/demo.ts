/**
 * Demo-only fixtures.
 *
 * The user-facing pages currently run against a single fixed wallet so the
 * cockpit can be demonstrated without wallet-connect or a seeded session.
 * This is synthetic demo data: it is not a real customer wallet and the pages
 * that read it render an explicit "Demo data" banner. Do not use these values
 * for risk decisions or production reporting.
 */

export const DEMO_WALLET_ADDRESS = "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb";

export const DEMO_DATA_LABEL = "Demo data";

export function demoUser() {
  return {
    id: "demo",
    username: "Demo Operator",
    role: "operator",
    wallet_address: DEMO_WALLET_ADDRESS,
  };
}
