import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { WalletDeepScan } from "../wallet-deep-scan";
import { ALPHA, makeScanResult } from "../wallet-test-fixtures";

jest.mock("recharts", () => {
  const Stub = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    RadarChart: Stub,
    PolarGrid: () => null,
    PolarAngleAxis: () => null,
    PolarRadiusAxis: () => null,
    Radar: () => null,
    LineChart: Stub,
    CartesianGrid: () => null,
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    Line: () => null,
  };
});

function resultWithDeepScan() {
  const base = makeScanResult();
  return makeScanResult({
    details: {
      ...base.details,
      deep_scan: {
        cycle_detected: true,
        cycles: [
          {
            counterparty: ALPHA,
            time_diff_seconds: 90,
            value: "2000000000000000000", // 2 ETH in wei
          },
        ],
        trace_back: {
          address: base.address,
          primary_sources: [[ALPHA, 3_000_000_000_000_000_000]],
          total_traced_value: 3_000_000_000_000_000_000,
        },
        risk_indicators: { high_frequency_cycles: true, centralized_funding: true },
        summary: "Funds returned to origin within 90 seconds.",
      },
    },
  });
}

describe("WalletDeepScan", () => {
  it("converts cycle and trace-back wei values to ETH", () => {
    render(
      <WalletDeepScan
        result={resultWithDeepScan()}
        history={[]}
        onRescan={jest.fn()}
      />,
    );
    expect(screen.getByText("2.00 ETH")).toBeInTheDocument();
    expect(screen.getByText("3.00 ETH")).toBeInTheDocument();
    expect(screen.queryByText(/2000000000000000000/)).not.toBeInTheDocument();
  });

  it("shows the real signal sources and model provenance", () => {
    render(
      <WalletDeepScan result={makeScanResult()} history={[]} onRescan={jest.fn()} />,
    );
    expect(screen.getAllByText(/Hybrid-ML-v2.1/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Source per axis/)).toBeInTheDocument();
    expect(screen.getByText(/Structuring: 6 transfers/)).toBeInTheDocument();
  });

  it("marks heuristic-only assessments when ML is unavailable", () => {
    const result = makeScanResult({
      details: {
        ...makeScanResult().details,
        breakdown: {
          ...makeScanResult().details.breakdown!,
          ml_prediction: {
            ml_score: 0,
            ml_confidence: 0,
            ml_available: false,
            ml_reason: "Model not available",
          },
        },
      },
    });
    render(<WalletDeepScan result={result} history={[]} onRescan={jest.fn()} />);
    expect(screen.getByText("Heuristic only")).toBeInTheDocument();
  });

  it("requests a re-scan from the toolbar", () => {
    const onRescan = jest.fn();
    render(<WalletDeepScan result={makeScanResult()} history={[]} onRescan={onRescan} />);
    fireEvent.click(screen.getByRole("button", { name: /Re-scan/i }));
    expect(onRescan).toHaveBeenCalled();
  });

  it("renders the never-scanned empty state", () => {
    render(
      <WalletDeepScan
        result={makeScanResult({ status: "never_scanned" })}
        history={[]}
        onRescan={jest.fn()}
      />,
    );
    expect(screen.getByText(/No assessment stored for this wallet/i)).toBeInTheDocument();
  });
});