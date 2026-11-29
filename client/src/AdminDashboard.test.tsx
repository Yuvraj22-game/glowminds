// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboard from "./AdminDashboard";

const analytics = {
  totalSessions: 4,
  totalMessages: 18,
  messagesPerDay: [],
  answerShare: { dialogflow: 10, llm: 5, system: 1 },
  fallbackRate: 0.3,
  latencyMs: { p50: 120, p95: 480 },
  topIntents: [{ intent: "stress_support", count: 8 }],
  positiveFeedbackRatio: 0.75,
  safetyFlagCount: 2,
};

describe("AdminDashboard", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/admin/session")) {
          return Response.json({ authenticated: false });
        }
        if (url.endsWith("/api/admin/login")) {
          return init?.body
            ? new Response(null, { status: 200 })
            : new Response(null, { status: 400 });
        }
        return Response.json(analytics);
      }),
    );
  });

  it("shows a password gate before admin analytics", async () => {
    render(<AdminDashboard />);
    expect(
      await screen.findByRole("heading", { name: "Admin sign in" }),
    ).toBeVisible();
    expect(screen.queryByText("Product pulse")).not.toBeInTheDocument();
  });

  it("loads aggregate analytics only after a successful sign-in", async () => {
    render(<AdminDashboard />);
    const password = await screen.findByLabelText("Admin password");
    fireEvent.change(password, { target: { value: "private-test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Product pulse" }),
      ).toBeVisible();
    });
    expect(screen.getByText("stress_support")).toBeVisible();
    expect(screen.getByText("Flagged safety events")).toBeVisible();
  });
});
