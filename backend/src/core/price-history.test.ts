import { describe, expect, it, vi } from "vitest";
import { downsample } from "../handlers/history-providers";
import { getPriceHistory, type HistoryProvider, type HistoryRow, type PriceHistoryDeps } from "./price-history";

const NOW = new Date("2026-11-30T12:00:00Z");
const series = { currency: "USD", points: [[Date.parse("2026-11-29T00:00:00Z"), "60000"], [Date.parse("2026-11-30T00:00:00Z"), "61000"]] as [number, string][] };

function deps(opts: { cached?: HistoryRow | null; fresh?: typeof series | null; providerFails?: boolean } = {}) {
  const provider: HistoryProvider = {
    supports: (c) => c === "crypto",
    history: vi.fn(async () => {
      if (opts.providerFails) throw new Error("timeout");
      return opts.fresh === undefined ? series : opts.fresh;
    }),
  };
  const put = vi.fn(async () => {});
  const d: PriceHistoryDeps = {
    cache: { get: vi.fn(async () => ({ data: opts.cached ?? null, error: null })) },
    writer: { put },
    providers: [provider],
    now: () => NOW,
    onError: vi.fn(),
  };
  return { d, provider, put };
}

const row = (hoursAgo: number, days = 30): HistoryRow => ({
  symbol: "BTC",
  asset_class: "crypto",
  days,
  points: { currency: "USD", points: [[1, "50000"]] },
  fetched_at: new Date(NOW.getTime() - hoursAgo * 3600_000).toISOString(),
});

describe("getPriceHistory", () => {
  it("usa el cache si está vigente y no llama al proveedor", async () => {
    const { d, provider } = deps({ cached: row(1) }); // 30 d: TTL 6 h
    const out = await getPriceHistory({ symbol: "btc", assetClass: "crypto", days: "30" }, d);
    expect(out).toMatchObject({ status: 200, body: { symbol: "BTC", stale: false, points: [{ price: "50000" }] } });
    expect(provider.history).not.toHaveBeenCalled();
  });

  it("refresca el cache vencido y lo guarda", async () => {
    const { d, put } = deps({ cached: row(2, 7) }); // 7 d: TTL 1 h
    const out = await getPriceHistory({ symbol: "BTC", assetClass: "crypto", days: 7 }, d);
    expect(out).toMatchObject({
      status: 200,
      body: { days: 7, currency: "USD", stale: false, points: [{ t: "2026-11-29T00:00:00.000Z", price: "60000" }, { price: "61000" }] },
    });
    expect(put).toHaveBeenCalledWith(expect.objectContaining({ symbol: "BTC", days: 7, fetched_at: NOW.toISOString() }));
  });

  it("si el proveedor falla, devuelve el cache vencido marcado como stale", async () => {
    const { d } = deps({ cached: row(48), providerFails: true });
    const out = await getPriceHistory({ symbol: "BTC", assetClass: "crypto", days: 30 }, d);
    expect(out).toMatchObject({ status: 200, body: { stale: true, points: [{ price: "50000" }] } });
    expect(d.onError).toHaveBeenCalled();
  });

  it("sin cache ni proveedor devuelve una serie vacía", async () => {
    const { d } = deps({ fresh: null });
    const out = await getPriceHistory({ symbol: "XYZ", assetClass: "forex", days: 365 }, d);
    expect(out).toMatchObject({ status: 200, body: { points: [], currency: null } });
  });

  it("valida símbolo, clase y rango", async () => {
    const { d } = deps();
    expect((await getPriceHistory({ symbol: "", assetClass: "crypto" }, d)).status).toBe(400);
    expect((await getPriceHistory({ symbol: "BTC", assetClass: "bonos" }, d)).status).toBe(400);
    expect((await getPriceHistory({ symbol: "BTC", assetClass: "crypto", days: "90" }, d)).status).toBe(400);
  });
});

describe("downsample", () => {
  it("deja como mucho el máximo, con el primero y el último", () => {
    const points = Array.from({ length: 1000 }, (_, i) => [i, String(i)] as [number, string]);
    const out = downsample(points, 200);
    expect(out).toHaveLength(200);
    expect(out[0]![0]).toBe(0);
    expect(out.at(-1)![0]).toBe(999);
  });
});
