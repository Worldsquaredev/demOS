import React from "react";
import { render, screen, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GpollBody } from "./gpoll-body";

let capturedOnDragEnd: ((r: any) => void) | undefined;

jest.mock("@hello-pangea/dnd", () => ({
  DragDropContext: ({ children, onDragEnd }: any) => {
    capturedOnDragEnd = onDragEnd;
    return <div data-testid="drag-drop-context">{children}</div>;
  },
  Droppable: ({ children }: any) => (
    <div data-testid="droppable">
      {children({ droppableProps: {}, innerRef: () => {}, placeholder: null }, {})}
    </div>
  ),
  Draggable: ({ children }: any) => (
    <div data-testid="draggable">
      {children({ draggableProps: {}, dragHandleProps: {}, innerRef: () => {} }, {})}
    </div>
  ),
}));

jest.mock("@/components/ui/use-toast", () => ({
  toast: jest.fn(),
  useToast: () => ({ toast: jest.fn() }),
}));

const POLL = {
  state: "ready",
  poll: {
    id: "p1",
    question: "Pick priorities",
    options: ["Alpha", "Bravo", "Charlie"],
    kind: "ranked",
    answered: false,
    pending: false,
    ringSize: 12,
  },
};

function renderBody() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GpollBody id="p1" />
    </QueryClientProvider>
  );
}

describe("GpollBody ranked ballot", () => {
  const posts: any[] = [];

  beforeEach(() => {
    posts.length = 0;
    capturedOnDragEnd = undefined;
    global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        posts.push({ url: u, body: JSON.parse(String(init.body)) });
        return { ok: true, json: async () => ({}) } as Response;
      }
      expect(u).toBe("/api/global-polls/p1");
      return { ok: true, json: async () => POLL } as Response;
    }) as unknown as typeof fetch;
  });

  it("drag-reorders via onDragEnd and submits the new order; no Move buttons", async () => {
    renderBody();

    await screen.findByText(
      "Rank every option. First is your favourite. Drag to reorder, or focus an option and use Space and the arrow keys."
    );
    expect(screen.queryByLabelText(/Move .* up/)).toBeNull();
    expect(screen.queryByLabelText(/Move .* down/)).toBeNull();
    expect(screen.getByLabelText("Alpha, ranked 1 of 3")).toBeTruthy();
    expect(screen.getByLabelText("Charlie, ranked 3 of 3")).toBeTruthy();

    expect(capturedOnDragEnd).toBeDefined();
    act(() => {
      capturedOnDragEnd!({ source: { index: 0 }, destination: { index: 2 } });
    });

    const submit = screen.getByRole("button", { name: "Answer anonymously" });
    await act(async () => { submit.click(); });

    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].url).toBe("/api/global-polls/p1/answer");
    expect(posts[0].body.choice).toEqual([1, 2, 0]);
  });

  it("ignores drops with no destination", async () => {
    renderBody();
    await screen.findByText("Alpha");
    act(() => {
      capturedOnDragEnd!({ source: { index: 0 }, destination: null });
    });
    const submit = screen.getByRole("button", { name: "Answer anonymously" });
    await act(async () => { submit.click(); });
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].body.choice).toEqual([0, 1, 2]);
  });
});
