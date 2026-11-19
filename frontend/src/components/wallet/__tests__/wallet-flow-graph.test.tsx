import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

import { WalletFlowGraph } from "../wallet-flow-graph";
import { ALPHA, GAMMA, makeNetwork } from "../wallet-test-fixtures";

function renderGraph(overrides: Partial<ComponentProps<typeof WalletFlowGraph>> = {}) {
  const onNodeClick = jest.fn();
  const onInvalidAddress = jest.fn();
  const onDepthChange = jest.fn();
  const props: ComponentProps<typeof WalletFlowGraph> = {
    network: makeNetwork(),
    loading: false,
    error: null,
    depth: 2,
    minValueEth: 0,
    highlight: null,
    onDepthChange,
    onMinValueChange: jest.fn(),
    onReload: jest.fn(),
    onClearHighlight: jest.fn(),
    onNodeClick,
    onInvalidAddress,
    ...overrides,
  };
  render(<WalletFlowGraph {...props} />);
  return { onNodeClick, onInvalidAddress, onDepthChange };
}

describe("WalletFlowGraph", () => {
  it("renders an accessible graph with the node count", () => {
    renderGraph();
    // The sink (GAMMA) is hidden by default, so 3 nodes / 3 edges are drawn.
    expect(screen.getByRole("img", { name: /Wallet flow graph, 3 nodes and 3 edges, 2 hops/i })).toBeInTheDocument();
    expect(screen.getByText("3 nodes / 3 edges")).toBeInTheDocument();
  });

  it("navigates on node click and keyboard activation", () => {
    const { onNodeClick } = renderGraph();
    const node = screen.getByRole("button", { name: /Alpha mule/ });
    fireEvent.click(node);
    expect(onNodeClick).toHaveBeenCalledWith(ALPHA);

    fireEvent.keyDown(node, { key: "Enter" });
    expect(onNodeClick).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(node, { key: " " });
    expect(onNodeClick).toHaveBeenCalledTimes(3);
  });

  it("blocks navigation for malformed addresses", () => {
    const { onNodeClick, onInvalidAddress } = renderGraph();
    fireEvent.click(screen.getByLabelText("Hide sinks"));
    const invalid = screen.getByRole("button", { name: /invalid address/ });
    fireEvent.click(invalid);
    expect(onInvalidAddress).toHaveBeenCalledWith(GAMMA);
    expect(onNodeClick).not.toHaveBeenCalledWith(GAMMA);
  });

  it("does not navigate when the root is clicked", () => {
    const { onNodeClick } = renderGraph();
    fireEvent.click(screen.getByRole("button", { name: /0x111111/ }));
    expect(onNodeClick).not.toHaveBeenCalled();
  });

  it("changes depth from the toolbar", () => {
    const { onDepthChange } = renderGraph();
    fireEvent.click(screen.getByRole("button", { name: "3 hops" }));
    expect(onDepthChange).toHaveBeenCalledWith(3);
  });

  it("renders the error state with retry", () => {
    const onReload = jest.fn();
    renderGraph({ error: "Graph service unavailable", onReload });
    expect(screen.getByText("Graph unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onReload).toHaveBeenCalled();
  });

  it("renders the loading state", () => {
    renderGraph({ loading: true });
    expect(screen.getByText(/Mapping 2-hop flow/i)).toBeInTheDocument();
  });

  it("renders an empty state with no edges", () => {
    renderGraph({ network: makeNetwork({ nodes: [], edges: [] }) });
    expect(screen.getByText(/No transactions in the selected window/i)).toBeInTheDocument();
  });
});