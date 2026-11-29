import { describe, expect, it, vi } from "vitest";
import type { PushSender, PushSubscriptionRow } from "./alerts";
import { calendarDaysUntil, checkUpcomingLockups, isLockupNotificationWindow, type LockupCheckStore } from "./lockups";

const SUB: PushSubscriptionRow = {
  id: "sub-1",
  user_id: "user-1",
  endpoint: "https://push.example/1",
  p256dh: "k1",
  auth: "a1",
  created_at: "2026-11-01T00:00:00.000Z",
};

describe("vencimientos de lockup (checkUpcomingLockups)", () => {
  it("omite la ejecución fuera de la ventana diaria de 15 minutos", async () => {
    const store: LockupCheckStore = {
      listUpcomingLockups: vi.fn(),
      listSubscriptionsForUser: vi.fn(),
      deleteSubscriptionById: vi.fn(),
    };
    const sender: PushSender = { send: vi.fn() };

    const outside = new Date("2026-11-29T15:30:00.000Z");
    expect(isLockupNotificationWindow(outside)).toBe(false);

    const summary = await checkUpcomingLockups(store, sender, vi.fn(), () => outside);
    expect(summary).toEqual({ skippedWindow: true, checked: 0, notified: 0, sent: 0, removedSubscriptions: 0 });
    expect(store.listUpcomingLockups).not.toHaveBeenCalled();
  });

  it("notifica lotes que vencen en 3 días o mañana y omite el resto", async () => {
    const now = new Date("2026-11-29T12:05:00.000Z");
    expect(isLockupNotificationWindow(now)).toBe(true);
    expect(calendarDaysUntil("2026-12-02T00:00:00.000Z", now)).toBe(3);
    expect(calendarDaysUntil("2026-11-30T00:00:00.000Z", now)).toBe(1);

    const store: LockupCheckStore = {
      listUpcomingLockups: vi.fn(async () => [
        {
          id: "lot-3d",
          portfolio_id: "p1",
          user_id: "user-1",
          symbol: "ETH",
          asset_class: "crypto",
          quantity: "2.5",
          source_name: "Binance",
          lockup_expiry: "2026-12-02T00:00:00.000Z",
        },
        {
          id: "lot-2d",
          portfolio_id: "p1",
          user_id: "user-1",
          symbol: "SOL",
          asset_class: "crypto",
          quantity: "10",
          source_name: "Ledger",
          lockup_expiry: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "lot-1d",
          portfolio_id: "p1",
          user_id: "user-1",
          symbol: "BTC",
          asset_class: "crypto",
          quantity: "0.2",
          source_name: "Binance",
          lockup_expiry: "2026-11-30T00:00:00.000Z",
        },
      ]),
      listSubscriptionsForUser: vi.fn(async () => [SUB]),
      deleteSubscriptionById: vi.fn(),
    };

    const send = vi.fn<PushSender["send"]>(async () => ({ ok: true }));
    const summary = await checkUpcomingLockups(store, { send }, vi.fn(), () => now);

    expect(summary).toEqual({ skippedWindow: false, checked: 3, notified: 2, sent: 2, removedSubscriptions: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[1].body).toContain("se libera en 3 días");
    expect(send.mock.calls[1]?.[1].body).toContain("se libera mañana");
  });

  it("elimina suscripciones vencidas (404/410) al fallar el push", async () => {
    const now = new Date("2026-11-29T12:00:00.000Z");
    const deleteSubscriptionById = vi.fn(async () => {});
    const store: LockupCheckStore = {
      listUpcomingLockups: vi.fn(async () => [
        {
          id: "lot-1d",
          portfolio_id: "p1",
          user_id: "user-1",
          symbol: "ETH",
          asset_class: "crypto",
          quantity: "1",
          source_name: "Binance",
          lockup_expiry: "2026-11-30T00:00:00.000Z",
        },
      ]),
      listSubscriptionsForUser: vi.fn(async () => [SUB]),
      deleteSubscriptionById,
    };

    const sender: PushSender = {
      send: vi.fn<PushSender["send"]>(async () => ({ ok: false, gone: true, error: new Error("410") })),
    };

    const summary = await checkUpcomingLockups(store, sender, vi.fn(), () => now);
    expect(summary.removedSubscriptions).toBe(1);
    expect(deleteSubscriptionById).toHaveBeenCalledWith("sub-1");
  });
});