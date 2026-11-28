import { describe, expect, it, vi } from "vitest";
import {
  type AlertCheckStore,
  type AlertStore,
  checkActiveAlerts,
  createAlert,
  deleteAlert,
  listAlerts,
  type PriceAlertRow,
  type PushSender,
  type PushSubscriptionRow,
  registerPushSubscription,
  unregisterPushSubscription,
  updateAlert,
} from "./alerts";

const P = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const U = "33333333-3333-4333-8333-333333333333";
const NOW = "2026-11-28T00:00:00Z";

const alertRow: PriceAlertRow = {
  id: A,
  user_id: U,
  portfolio_id: P,
  symbol: "BTC",
  asset_class: "crypto",
  source_name: null,
  condition: "above",
  target_price: "70000",
  active: true,
  triggered_at: null,
  created_at: NOW,
};

const subRow: PushSubscriptionRow = {
  id: "44444444-4444-4444-8444-444444444444",
  user_id: U,
  endpoint: "https://push.example.com/sub/1",
  p256dh: "key-p256dh",
  auth: "key-auth",
  created_at: NOW,
};

function makeStore(overrides: Partial<AlertStore> = {}): AlertStore {
  return {
    listAlerts: vi.fn(async () => ({ data: [alertRow], error: null })),
    createAlert: vi.fn(async () => ({ data: alertRow, error: null })),
    updateAlert: vi.fn(async () => ({ data: alertRow, error: null })),
    deleteAlert: vi.fn(async () => ({ data: true, error: null })),
    upsertPushSubscription: vi.fn(async () => ({ data: subRow, error: null })),
    deletePushSubscription: vi.fn(async () => ({ data: true, error: null })),
    ...overrides,
  };
}

const noop = () => undefined;

describe("alerts CRUD", () => {
  it("lista alertas en camelCase", async () => {
    const outcome = await listAlerts(P, makeStore(), noop);
    expect(outcome).toEqual({
      status: 200,
      body: [
        {
          id: A,
          portfolioId: P,
          symbol: "BTC",
          assetClass: "crypto",
          sourceName: null,
          condition: "above",
          targetPrice: "70000",
          active: true,
          triggeredAt: null,
          createdAt: NOW,
        },
      ],
    });
  });

  it("crea una alerta normalizando el símbolo a mayúsculas", async () => {
    const store = makeStore();
    const outcome = await createAlert(
      P,
      { symbol: " btc ", assetClass: "crypto", condition: "above", targetPrice: "70000" },
      store,
      noop,
    );

    expect(outcome.status).toBe(201);
    expect(store.createAlert).toHaveBeenCalledWith({
      portfolio_id: P,
      symbol: "BTC",
      asset_class: "crypto",
      source_name: null,
      condition: "above",
      target_price: "70000",
    });
  });

  it("rechaza precio objetivo <= 0 o condición inválida", async () => {
    const store = makeStore();
    expect((await createAlert(P, { symbol: "BTC", assetClass: "crypto", condition: "above", targetPrice: "0" }, store, noop)).status).toBe(400);
    expect((await createAlert(P, { symbol: "BTC", assetClass: "crypto", condition: "equal", targetPrice: "10" }, store, noop)).status).toBe(400);
    expect(store.createAlert).not.toHaveBeenCalled();
  });

  it("al reactivar una alerta limpia triggered_at", async () => {
    const store = makeStore();
    const outcome = await updateAlert(A, { active: true }, store, noop);
    expect(outcome.status).toBe(200);
    expect(store.updateAlert).toHaveBeenCalledWith(A, { active: true, triggered_at: null });
  });

  it("borra una alerta con 204 o 404 si no existe", async () => {
    expect((await deleteAlert(A, makeStore(), noop)).status).toBe(204);
    expect((await deleteAlert(A, makeStore({ deleteAlert: vi.fn(async () => ({ data: false, error: null })) }), noop)).status).toBe(404);
  });

  it("registra y elimina suscripciones push", async () => {
    const store = makeStore();
    const reg = await registerPushSubscription(
      { endpoint: "https://push.example.com/sub/1", p256dh: "k1", auth: "k2" },
      store,
      noop,
    );
    expect(reg.status).toBe(201);

    const del = await unregisterPushSubscription({ endpoint: "https://push.example.com/sub/1" }, store, noop);
    expect(del.status).toBe(204);
  });
});

describe("checkActiveAlerts (idempotente)", () => {
  function makeCheckStore(overrides: Partial<AlertCheckStore> = {}): AlertCheckStore {
    return {
      listActiveAlerts: vi.fn(async () => [alertRow]),
      getPricesForSymbols: vi.fn(async () => [{ symbol: "BTC", asset_class: "crypto", price: "71500.50" }]),
      markTriggered: vi.fn(async () => true),
      listSubscriptionsForUser: vi.fn(async () => [subRow]),
      deleteSubscriptionById: vi.fn(async () => undefined),
      ...overrides,
    };
  }

  it("dispara la alerta cuando se cumple la condición y envía el push", async () => {
    const store = makeCheckStore();
    const sender: PushSender = { send: vi.fn(async () => ({ ok: true as const })) };

    const summary = await checkActiveAlerts(store, sender, noop, () => NOW);

    expect(summary).toEqual({ checked: 1, triggered: 1, sent: 1, removedSubscriptions: 0 });
    expect(store.markTriggered).toHaveBeenCalledWith(A, NOW);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("no envía push si markTriggered devuelve false (ya fue disparada)", async () => {
    const store = makeCheckStore({ markTriggered: vi.fn(async () => false) });
    const sender: PushSender = { send: vi.fn(async () => ({ ok: true as const })) };

    const summary = await checkActiveAlerts(store, sender, noop, () => NOW);

    expect(summary).toEqual({ checked: 1, triggered: 0, sent: 0, removedSubscriptions: 0 });
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("no dispara si el precio todavía no cruzó el objetivo", async () => {
    const store = makeCheckStore({
      getPricesForSymbols: vi.fn(async () => [{ symbol: "BTC", asset_class: "crypto", price: "65000" }]),
    });
    const sender: PushSender = { send: vi.fn(async () => ({ ok: true as const })) };

    const summary = await checkActiveAlerts(store, sender, noop, () => NOW);

    expect(summary).toEqual({ checked: 1, triggered: 0, sent: 0, removedSubscriptions: 0 });
    expect(store.markTriggered).not.toHaveBeenCalled();
  });

  it("elimina suscripciones vencidas (410 Gone)", async () => {
    const store = makeCheckStore();
    const sender: PushSender = {
      send: vi.fn(async () => ({ ok: false as const, gone: true, error: new Error("410") })),
    };

    const summary = await checkActiveAlerts(store, sender, noop, () => NOW);

    expect(summary).toEqual({ checked: 1, triggered: 1, sent: 0, removedSubscriptions: 1 });
    expect(store.deleteSubscriptionById).toHaveBeenCalledWith(subRow.id);
  });
});