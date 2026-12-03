import { render, screen } from "@testing-library/react";
import OrganizationPanel from "../organization-panel";
import { ToastProvider } from "@/lib/toast-context";
import { fetchAPI } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  fetchAPI: jest.fn(),
}));

const fetchAPIMock = fetchAPI as jest.MockedFunction<typeof fetchAPI>;

const FABRICATED_PARTNERS = [
  ["Tech", "combank"].join(""),
  ["Binance", " Institutional"].join(""),
  ["Coinbase", " Prime"].join(""),
  ["Vietin", "Bank"].join(""),
  ["VN", "DC"].join(""),
  ["OKX", " Settlement"].join(""),
];

function jsonResponse(payload: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => payload,
  } as unknown as Response;
}

function renderPanel() {
  return render(
    <ToastProvider>
      <OrganizationPanel />
    </ToastProvider>,
  );
}

describe("OrganizationPanel", () => {
  beforeEach(() => {
    fetchAPIMock.mockReset();
  });

  it("shows an empty state when the API returns no organizations", async () => {
    fetchAPIMock.mockResolvedValue(jsonResponse({ items: [] }));

    renderPanel();

    expect(await screen.findByText(/No organizations yet/i)).toBeInTheDocument();
    for (const name of FABRICATED_PARTNERS) {
      expect(screen.queryByText(name, { exact: false })).not.toBeInTheDocument();
    }
  });

  it("renders organizations supplied by the backend", async () => {
    fetchAPIMock.mockResolvedValue(
      jsonResponse({
        items: [
          {
            id: "b2f6b0d2-3e3f-4a2a-9e0e-7b3f7d1c2a10",
            name: "Northwind Custody",
            slug: "northwind",
            category: "Banking",
            tier: "Tier 1 Enterprise",
            status: "Active",
            api_calls: 42,
            sla: "99.95%",
            chains: ["ETH"],
          },
        ],
      }),
    );

    renderPanel();

    expect(await screen.findByText("Northwind Custody")).toBeInTheDocument();
    expect(screen.getByText("northwind")).toBeInTheDocument();
    expect(screen.queryByText(/No organizations yet/i)).not.toBeInTheDocument();
  });
});
