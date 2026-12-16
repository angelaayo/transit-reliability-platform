import { describe, it, expect, vi, afterEach } from "vitest";
import { api } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockFetch(status: number, body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        json: async () => Promise.resolve(body),
      } as Response),
    ),
  );
}

describe("api client", () => {
  it("parses a list response", async () => {
    mockFetch(200, { data: [{ routeId: "7", otpPct: 68 }], meta: { count: 1 } });
    const res = await api.routeReliability("capmetro", true);
    expect(res.meta.count).toBe(1);
    expect(res.data[0]?.routeId).toBe("7");
  });

  it("includes the low-coverage flag in the query", async () => {
    const spy = vi.fn(async (_url: string) =>
      Promise.resolve({ ok: true, status: 200, json: async () => ({ data: [], meta: {} }) } as Response),
    );
    vi.stubGlobal("fetch", spy);
    await api.routeReliability("capmetro", false);
    expect(String(spy.mock.calls[0]?.[0])).toContain("includeLowCoverage=false");
  });

  it("throws the server error message on a 4xx", async () => {
    mockFetch(404, { error: { message: "Unknown agency: nope", statusCode: 404 } });
    await expect(api.routeReliability("nope", true)).rejects.toThrow(/Unknown agency/);
  });
});
