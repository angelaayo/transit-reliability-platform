import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DistributionBar } from "./DistributionBar";

afterEach(cleanup);

describe("DistributionBar", () => {
  it("summarises the split in an accessible label", () => {
    render(<DistributionBar earlyN={1} onTimeN={3} lateN={2} />);
    const bar = screen.getByRole("img");
    expect(bar.getAttribute("aria-label")).toBe("3 on time, 2 late, 1 early of 6");
  });

  it("renders only the non-zero segments", () => {
    const { container } = render(<DistributionBar earlyN={0} onTimeN={4} lateN={1} />);
    expect(container.querySelectorAll(".seg").length).toBe(2);
    expect(container.querySelectorAll(".seg-early").length).toBe(0);
  });
});
