import { describe, expect, it, vi } from "vitest";
import type { PushSender, PushSubscriptionRow } from "./alerts";
import { buildWeeklyPayload, portfolioWeek, sendWeeklySummaries, type WeeklySummaryStore } from "./weekly-summary";

const NOW = new Date("2026-11-30T12:00:00Z");
const P = { id: "p1", name: "Principal", base_currency: "USD" };
const snap = (daysAgo: number, value: string) => ({ total_value: value, created_at: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString() });

describe("portfolioWeek", () => {
  it("compara la última foto con la de hace 7 días", () => {
    const w = portfolioWeek(P, [snap(8, "900"), snap(7, "1000"), snap(3, "1050"), snap(0, "1100")], NOW)!;
    expect(w.value).toBe(1100);
    expect(w.change).toBe(100);
    expect(w.changePercent).toBeCloseTo(10);
  });

  it("con una sola foto o fotos muy cercanas no informa variación", () => {
    expect(portfolioWeek(P, [snap(0, "1000")], NOW)).toMatchObject({ value: 1000, change: null });
    expect(portfolioWeek(P, [snap(1, "900"), snap(0, "1000")], NOW)).toMatchObject({ change: null });
    expect(portfolioWeek(P, [], NOW)).toBeNull();
  });
});

describe("buildWeeklyPayload", () => {
  it("arma el texto con el patrimonio y la variación", () => {
    const payload = buildWeeklyPayload([{ name: "Principal", currency: "USD", value: 1100, change: 100, changePercent: 10 }]);
    expect(payload.title).toBe("Tu resumen semanal");
    expect(payload.body).toContain("+10,0 % en la semana");
    expect(payload.url).toBe("/");
  });

  it("con varios portfolios pone el nombre de cada uno", () => {
    const payload = buildWeeklyPayload([
      { name: "A", currency: "USD", value: 1, change: null, changePercent: null },
      { name: "B", currency: "ARS", value: 2, change: -1, changePercent: -50 },
    ]);
    expect(payload.body).toMatch(/^A: .* · B: .*−50,0 %/);
  });
});

describe("sendWeeklySummaries", () => {
  const sub = (id: string): PushSubscriptionRow => ({ id, user_id: "u1", endpoint: `https://push/${id}`, p256dh: "k", auth: "a", created_at: "" }) as PushSubscriptionRow;

  function setup(snapshots = [snap(7, "1000"), snap(0, "1100")]) {
    const store: WeeklySummaryStore = {
      listUsersWithSubscriptions: vi.fn(async () => ["u1", "u2"]),
      listPortfoliosForUser: vi.fn(async (u: string) => (u === "u1" ? [P] : [])),
      listSnapshotsSince: vi.fn(async () => snapshots),
      listSubscriptionsForUser: vi.fn(async () => [sub("s1"), sub("s2")]),
      deleteSubscriptionById: vi.fn(async () => undefined),
    };
    const sender: PushSender = {
      send: vi.fn(async (s) => (s.endpoint.endsWith("s2") ? { ok: false as const, gone: true, error: null } : { ok: true as const })),
    };
    return { store, sender };
  }

  it("manda el resumen, saltea a quien no tiene fotos y borra suscripciones vencidas", async () => {
    const { store, sender } = setup();
    const result = await sendWeeklySummaries(store, sender, { now: NOW });
    expect(result).toEqual({ users: 2, sent: 1, skipped: 1, failed: 0, removedSubscriptions: 1 });
    expect(store.deleteSubscriptionById).toHaveBeenCalledWith("s2");
    expect((sender.send as ReturnType<typeof vi.fn>).mock.calls[0]![1].body).toContain("+10,0 %");
  });
});
