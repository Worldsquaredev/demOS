import React from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Dashboard from "./page";

const mockUseSession = jest.fn();

jest.mock("next-auth/react", () => ({
  useSession: () => mockUseSession(),
}));

const renderWithQuery = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Dashboard />
    </QueryClientProvider>
  );

const signedIn = () =>
  mockUseSession.mockReturnValue({
    data: { user: { id: "u1", name: "Ada Lovelace", email: "ada@example.com" } },
    status: "authenticated",
  });

describe("Dashboard (Home)", () => {
  beforeEach(() => {
    global.fetch = jest.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      const body = u.includes("/api/activity") ? { items: [] } : { data: [] };
      return { ok: true, json: async () => body } as Response;
    }) as unknown as typeof fetch;
  });

  it("prompts signed-out visitors to sign in", () => {
    mockUseSession.mockReturnValue({ data: null, status: "unauthenticated" });
    renderWithQuery();

    expect(screen.getByText("Sign in to see your dashboard.")).toBeInTheDocument();
  });

  it("guides a new member to a community and shows no fabricated content", async () => {
    signedIn();
    renderWithQuery();

    expect(await screen.findByText("Join or start a community")).toBeInTheDocument();
    expect(screen.getByText("Welcome back, Ada")).toBeInTheDocument();

    // No fabricated stats or activity
    expect(screen.queryByText("1,250")).not.toBeInTheDocument();
    expect(screen.queryByText(/streak/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Town Hall Meeting")).not.toBeInTheDocument();
    expect(screen.queryByText(/still being built/i)).not.toBeInTheDocument();

    // No links to pages that don't exist
    for (const dead of ["/resources", "/guidelines", "/discover"]) {
      expect(document.querySelector(`a[href="${dead}"]`)).toBeNull();
    }
  });
});
