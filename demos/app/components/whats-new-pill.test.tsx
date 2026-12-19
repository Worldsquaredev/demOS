import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { WhatsNewPill } from "./whats-new-pill";

const calls: Array<{ method: string; body?: string }> = [];
function serve(show: boolean, opened = true) {
  calls.length = 0;
  (global as any).fetch = jest.fn(async (_u: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", body: init?.body as string | undefined });
    const body = init?.method === "POST"
      ? { ok: true, opened, url: "https://demos.us.com/changelog/#0.1.6" }
      : show ? { show: true, version: "0.1.6", url: "https://demos.us.com/changelog/#0.1.6" } : { show: false };
    return { ok: true, json: async () => body } as Response;
  });
}
const online = (on: boolean) => Object.defineProperty(window.navigator, "onLine", { value: on, configurable: true });

afterEach(() => online(true));

it("shows after an update and opens the changelog", async () => {
  serve(true);
  render(<WhatsNewPill />);
  expect(await screen.findByText("Updated to 0.1.6")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See what's new" }));
  await waitFor(() => expect(screen.queryByText("Updated to 0.1.6")).toBeNull());
  expect(calls.at(-1)).toEqual({ method: "POST", body: JSON.stringify({ action: "open" }) });
});

it("opens a tab itself when the node could not hand it to the browser", async () => {
  serve(true, false);
  const open = jest.spyOn(window, "open").mockImplementation(() => null);
  render(<WhatsNewPill />);
  fireEvent.click(await screen.findByRole("button", { name: "See what's new" }));
  await waitFor(() => expect(open).toHaveBeenCalledWith("https://demos.us.com/changelog/#0.1.6", "_blank", "noopener,noreferrer"));
  open.mockRestore();
});

it("offline: says the page needs an internet connection and stays", async () => {
  serve(true);
  online(false);
  render(<WhatsNewPill />);
  fireEvent.click(await screen.findByRole("button", { name: "See what's new" }));
  expect((await screen.findByRole("alert")).textContent).toBe("This page needs an internet connection.");
  expect(screen.getByText("Updated to 0.1.6")).toBeTruthy();
  expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
});

it("close hides it", async () => {
  serve(true);
  render(<WhatsNewPill />);
  fireEvent.click(await screen.findByRole("button", { name: "Close the what's new message" }));
  await waitFor(() => expect(screen.queryByText("Updated to 0.1.6")).toBeNull());
  expect(calls.at(-1)?.body).toBe(JSON.stringify({ action: "close" }));
});

it("renders nothing when the node says not to show it", async () => {
  serve(false);
  const { container } = render(<WhatsNewPill />);
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(container.textContent).toBe("");
});
