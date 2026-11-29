// @vitest-environment jsdom

import { cleanup, render, screen, waitFor, act } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessageDto } from "../../shared/events";
import App from "./App";

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (payload?: unknown) => void>();
  const socket = {
    on: vi.fn((event: string, handler: (payload?: unknown) => void) => {
      handlers.set(event, handler);
      return socket;
    }),
    emit: vi.fn(),
    connect: vi.fn(() => handlers.get("connect")?.()),
    disconnect: vi.fn(),
    io: {
      on: vi.fn((event: string, handler: (payload?: unknown) => void) => {
        handlers.set(event, handler);
      }),
    },
  };
  return { handlers, socket };
});

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => mocks.socket),
}));

const userMessage: ChatMessageDto = {
  id: "user-message",
  role: "user",
  content: "I feel a little overwhelmed",
  intent: null,
  confidence: null,
  source: "system",
  isFallback: false,
  latencyMs: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  feedback: null,
};
const botMessage: ChatMessageDto = {
  id: "bot-message",
  role: "bot",
  content: "Try taking one slow breath.",
  intent: "support",
  confidence: 0.9,
  source: "dialogflow",
  isFallback: false,
  latencyMs: 120,
  createdAt: "2026-01-01T00:00:01.000Z",
  feedback: null,
};

describe("GlowMinds client", () => {
  let history: ChatMessageDto[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(window.crypto, "randomUUID", {
      configurable: true,
      value: () => "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a",
    });
    mocks.handlers.clear();
    mocks.socket.on.mockClear();
    mocks.socket.emit.mockClear();
    mocks.socket.connect.mockClear();
    mocks.socket.disconnect.mockClear();
    history = [];
    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        return new Response(null, { status: 204 });
      }
      if (init?.method === "DELETE") {
        history = [];
        return new Response(null, { status: 204 });
      }
      if (url.includes("/messages?")) {
        return new Response(
          JSON.stringify({ messages: history, nextCursor: null }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("streams a reply, restores history, saves feedback, and clears the session", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    await screen.findByText("Connected");
    const input = screen.getByRole("textbox", { name: "Write your message" });
    await user.type(input, "I feel a little overwhelmed{Enter}");

    const sendCall = mocks.socket.emit.mock.calls.find(
      ([event]) => event === "chat:send",
    );
    expect(sendCall).toBeDefined();
    const payload = sendCall?.[1] as { requestId: string; text: string };
    expect(payload.text).toBe("I feel a little overwhelmed");

    act(() => {
      mocks.handlers.get("bot:chunk")?.({
        requestId: payload.requestId,
        chunk: "Try taking one slow breath.",
      });
      history = [userMessage, botMessage];
      mocks.handlers.get("bot:done")?.({
        requestId: payload.requestId,
        message: botMessage,
      });
    });
    expect(await screen.findByText(botMessage.content)).toBeInTheDocument();
    expect(screen.getByText("Dialogflow")).toBeInTheDocument();

    unmount();
    render(<App />);
    expect(await screen.findByText(userMessage.content)).toBeInTheDocument();
    expect(await screen.findByText(botMessage.content)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "This response was helpful" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/messages/${botMessage.id}/feedback`,
        expect.objectContaining({ method: "POST" }),
      ),
    );
    expect(
      screen.getByRole("button", { name: "This response was helpful" }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Clear my data" }));
    expect(
      await screen.findByText("Hi there. I'm glad you're here."),
    ).toBeInTheDocument();
    expect(history).toEqual([]);
  });

  it("shows a clear warning about AI processing and professional support", () => {
    render(<App />);

    expect(
      screen.getByText(/Messages may be processed by a third-party AI service/),
    ).toBeInTheDocument();
    expect(screen.getByText(/isn't professional help/)).toBeInTheDocument();
  });
});
