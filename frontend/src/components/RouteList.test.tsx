import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RouteList } from "./RouteList";
import type { RouteReliability } from "../api";

afterEach(cleanup);

const routes: RouteReliability[] = [
  {
    agency: "capmetro",
    routeId: "1",
    sampleSize: 10,
    onTimeN: 4,
    earlyN: 1,
    lateN: 5,
    otpPct: 40,
    p50DelaySecs: 124,
    p90DelaySecs: 584,
    lowCoverage: true,
  },
  {
    agency: "capmetro",
    routeId: "10",
    sampleSize: 40,
    onTimeN: 35,
    earlyN: 2,
    lateN: 3,
    otpPct: 88,
    p50DelaySecs: 60,
    p90DelaySecs: 300,
    lowCoverage: false,
  },
];

describe("RouteList", () => {
  it("renders a row per route and flags low coverage", () => {
    render(<RouteList routes={routes} selectedRouteId={null} onSelect={() => {}} />);
    expect(screen.getByText("Route 1")).toBeTruthy();
    expect(screen.getByText("Route 10")).toBeTruthy();
    // only the low-coverage route shows the flag
    expect(screen.getAllByText("low data").length).toBe(1);
  });

  it("calls onSelect with the route id when a row is clicked", () => {
    const onSelect = vi.fn();
    render(<RouteList routes={routes} selectedRouteId={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByText("Route 10"));
    expect(onSelect).toHaveBeenCalledWith("10");
  });

  it("shows an empty message with no routes", () => {
    render(<RouteList routes={[]} selectedRouteId={null} onSelect={() => {}} />);
    expect(screen.getByText(/No routes with reliability data/)).toBeTruthy();
  });
});
