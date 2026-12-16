import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// Mock the API module so the App test exercises the wiring, not the network.
vi.mock("./api", () => {
  const route = {
    agency: "capmetro",
    routeId: "7",
    sampleSize: 30,
    onTimeN: 20,
    earlyN: 2,
    lateN: 8,
    otpPct: 67,
    p50DelaySecs: 60,
    p90DelaySecs: 420,
    lowCoverage: false,
  };
  const empty = { data: [], meta: { count: 0 } };
  return {
    api: {
      routeReliability: vi.fn(() => Promise.resolve({ data: [route], meta: { count: 1 } })),
      timeOfDay: vi.fn(() => Promise.resolve(empty)),
      dayOfWeek: vi.fn(() => Promise.resolve(empty)),
      stops: vi.fn(() => Promise.resolve(empty)),
      agencies: vi.fn(() => Promise.resolve(empty)),
    },
  };
});

import { App } from "./App";

afterEach(cleanup);

describe("App", () => {
  it("loads routes then shows detail on selection", async () => {
    render(<App />);
    // route appears once loaded
    const row = await screen.findByText("Route 7");
    fireEvent.click(row);
    // the detail panel renders its breakdown headings
    expect(await screen.findByText("By time of day")).toBeTruthy();
    expect(screen.getByText("By day of week")).toBeTruthy();
  });
});
