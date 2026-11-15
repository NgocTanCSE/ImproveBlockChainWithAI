

export const DEMO_WALLET_ADDRESS = "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb";

export function demoUser() {
  return {
    id: "demo",
    username: "Demo Operator",
    role: "operator",
    wallet_address: DEMO_WALLET_ADDRESS,
  };
}
