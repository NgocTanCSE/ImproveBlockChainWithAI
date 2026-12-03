import { fireEvent, render, screen, within } from "@testing-library/react";

import { WalletCounterpartyMix } from "../wallet-counterparty-mix";
import { BETA, ROOT, makeNetwork } from "../wallet-test-fixtures";

function renderMix(overrides: Partial<React.ComponentProps<typeof WalletCounterpartyMix>> = {}) {
  const onOpen = jest.fn();
  render(
    <WalletCounterpartyMix
      network={makeNetwork()}
      onOpen={onOpen}
      onReload={jest.fn()}
      {...overrides}
    />,
  );
  return { onOpen };
}

describe("WalletCounterpartyMix", () => {
  it("renders root-incident counterparties exactly once", () => {
    renderMix();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Alpha mule")).toBeInTheDocument();
    expect(within(table).getByText("Beta trader")).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(3); // header + 2 counterparties
  });

  it("filters to risky counterparties", () => {
    renderMix();
    fireEvent.click(screen.getByLabelText("Risky only"));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Alpha mule")).toBeInTheDocument();
    expect(within(table).queryByText("Beta trader")).not.toBeInTheDocument();
  });

  it("filters by search query", () => {
    renderMix();
    fireEvent.change(screen.getByLabelText("Search counterparties"), {
      target: { value: "Beta" },
    });
    const table = screen.getByRole("table");
    expect(within(table).getByText("Beta trader")).toBeInTheDocument();
    expect(within(table).queryByText("Alpha mule")).not.toBeInTheDocument();
  });

  it("opens a counterparty from the table", () => {
    const { onOpen } = renderMix();
    const openButtons = screen.getAllByRole("button", { name: "Open" });
    fireEvent.click(openButtons[0]);
    expect(onOpen).toHaveBeenCalledWith(BETA);
  });

  it("renders the error state", () => {
    renderMix({ error: "Network request failed", network: null });
    expect(screen.getByText("Network request failed")).toBeInTheDocument();
  });

  it("renders an empty state when only the root exists", () => {
    renderMix({
      network: makeNetwork({
        nodes: [
          {
            id: ROOT,
            label: null,
            entity_type: "Trader",
            risk_score: 0,
            account_status: "active",
            is_blacklisted: false,
            is_sink: false,
            invalid_address: false,
            hop: 0,
            is_root: true,
            in_tx_count: 0,
            out_tx_count: 0,
            in_value_eth: 0,
            out_value_eth: 0,
            tx_count: 0,
            degree: 0,
          },
        ],
        edges: [],
      }),
    });
    expect(screen.getByText(/No counterparties in the selected window/i)).toBeInTheDocument();
  });
});