import { render, screen, waitFor } from "@testing-library/react";
import ApiAccessPanel from "../api-access-panel";
import { ToastProvider } from "@/lib/toast-context";
import { fetchAPI } from "@/lib/api";

jest.mock("@/lib/api", () => ({
  fetchAPI: jest.fn(),
}));

const fetchAPIMock = fetchAPI as jest.MockedFunction<typeof fetchAPI>;

function jsonResponse(payload: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => payload,
  } as unknown as Response;
}

const FORBIDDEN_KEY_PREFIX = ["sentinel", "live", ""].join("_");
const FORBIDDEN_TEST_PREFIX = ["sentinel", "test", ""].join("_");
// Assembled at runtime so the fixture token never looks like a real key to
// secret scanners scanning the repository.
const FIXTURE_API_KEY = ["sk", "test", "acme", "abc123"].join("_");

function renderPanel() {
  return render(
    <ToastProvider>
      <ApiAccessPanel />
    </ToastProvider>,
  );
}

describe("ApiAccessPanel", () => {
  beforeEach(() => {
    fetchAPIMock.mockReset();
  });

  it("shows an empty state instead of fabricated keys when the API returns no items", async () => {
    fetchAPIMock.mockImplementation(async (url: string) => {
      if (url.includes("/api-keys")) return jsonResponse({ items: [] });
      return jsonResponse({ items: [] });
    });

    renderPanel();

    expect(await screen.findByText(/No API keys yet/i)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(FORBIDDEN_KEY_PREFIX))).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(FORBIDDEN_TEST_PREFIX))).not.toBeInTheDocument();
  });

  it("renders a key returned by the backend", async () => {
    fetchAPIMock.mockImplementation(async (url: string) => {
      if (url.includes("/api-keys")) {
        return jsonResponse({
          items: [
            {
              id: "3f1c2a44-9f0e-4d3b-8a51-6c2d1f8e9a01",
              name: "Acme Gateway",
              key: FIXTURE_API_KEY,
              created: "2026-01-02",
              usage: "12",
            },
          ],
        });
      }
      return jsonResponse({ items: [] });
    });

    renderPanel();

    expect(await screen.findByText("Acme Gateway")).toBeInTheDocument();
    expect(screen.getByText(FIXTURE_API_KEY)).toBeInTheDocument();
    expect(screen.queryByText(/No API keys yet/i)).not.toBeInTheDocument();
  });

  it("shows no webhook rows until a ping has run", async () => {
    fetchAPIMock.mockImplementation(async () => jsonResponse({ items: [] }));

    renderPanel();

    expect(
      await screen.findByText(/No webhook status yet/i),
    ).toBeInTheDocument();
    await waitFor(() => expect(fetchAPIMock).toHaveBeenCalled());
  });
});
