import { fireEvent, render, screen } from "@testing-library/react";

import { WalletVerdict } from "../wallet-verdict";
import { makeScanResult } from "../wallet-test-fixtures";

describe("WalletVerdict", () => {
  it("shows the recommended action and ranked factors", () => {
    render(<WalletVerdict result={makeScanResult()} onAction={jest.fn()} />);
    expect(screen.getByText("Block wallet".toUpperCase())).toBeInTheDocument();
    expect(screen.getByText("Money laundering")).toBeInTheDocument();
    expect(screen.getByText("ML fraud probability")).toBeInTheDocument();
    expect(screen.getByText(/Risk 78.0% \(HIGH\)/)).toBeInTheDocument();
  });

  it("requires confirmation before blocking", () => {
    const onAction = jest.fn();
    render(<WalletVerdict result={makeScanResult()} onAction={onAction} />);

    fireEvent.click(screen.getByRole("button", { name: "Block" }));
    expect(screen.getByText("Block wallet")).toBeInTheDocument();
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Block wallet")).not.toBeInTheDocument();
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Block" }));
    fireEvent.click(screen.getByRole("button", { name: "Freeze wallet" }));
    expect(onAction).toHaveBeenCalledWith("block");
  });

  it("escalates after confirmation", () => {
    const onAction = jest.fn();
    render(<WalletVerdict result={makeScanResult()} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Escalate" }));
    // Radix hides the background trigger, so only the dialog confirm remains.
    fireEvent.click(screen.getByRole("button", { name: "Escalate" }));
    expect(onAction).toHaveBeenCalledWith("escalate");
  });

  it("monitors without changing status", () => {
    const onAction = jest.fn();
    render(<WalletVerdict result={makeScanResult()} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Monitor" }));
    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    expect(onAction).toHaveBeenCalledWith("monitor");
  });

  it("renders a blacklist override banner", () => {
    render(
      <WalletVerdict
        result={makeScanResult({ blacklisted: true, recommended_action: "BLOCK_WALLET" })}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getAllByText("Blacklist match").length).toBeGreaterThan(0);
  });

  it("renders divergence when stored and model scores differ by more than 20", () => {
    render(
      <WalletVerdict
        result={makeScanResult({ risk_score: 20, stored_risk_score: 90, headline_score: 90, headline_level: "CRITICAL" })}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByText("Data divergence")).toBeInTheDocument();
  });

  it("renders the never-scanned empty state", () => {
    render(
      <WalletVerdict
        result={makeScanResult({ status: "never_scanned" })}
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByText(/Run an AI scan to generate a verdict/i)).toBeInTheDocument();
  });
});