import { describe, expect, it, vi } from "vitest";
import { deleteAccount, type AccountDeps } from "./account";
import type { PortfolioStore } from "./portfolios";

function deps(over: Partial<AccountDeps> = {}, failOn?: string) {
  const calls: string[] = [];
  const portfolios = {
    listPortfolios: vi.fn(async () => ({
      data: [
        { id: "p1", name: "A", base_currency: "USD", created_at: "" },
        { id: "p2", name: "B", base_currency: "ARS", created_at: "" },
      ],
      error: null,
    })),
    deletePortfolio: vi.fn(async (id: string) => {
      calls.push(`portfolio:${id}`);
      return id === failOn ? { data: null, error: { code: "XX", message: "falla" } } : { data: null, error: null };
    }),
  } as unknown as PortfolioStore;
  const d: AccountDeps = {
    portfolios,
    currentUserId: vi.fn(async () => "user-1"),
    deletePushSubscriptions: vi.fn(async () => void calls.push("push")),
    deleteAuthUser: vi.fn(async (id: string) => void calls.push(`auth:${id}`)),
    onError: vi.fn(),
    ...over,
  };
  return { d, calls };
}

describe("deleteAccount", () => {
  it("borra los portfolios, las suscripciones y al final el usuario", async () => {
    const { d, calls } = deps();
    expect(await deleteAccount({ confirm: "BORRAR" }, d)).toEqual({ status: 204, body: null });
    expect(calls).toEqual(["portfolio:p1", "portfolio:p2", "push", "auth:user-1"]);
  });

  it("sin la confirmación exacta no borra nada", async () => {
    const { d, calls } = deps();
    expect((await deleteAccount({ confirm: "borrar" }, d)).status).toBe(400);
    expect((await deleteAccount(undefined, d)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("si falla un portfolio no borra el usuario (se puede reintentar)", async () => {
    const { d, calls } = deps({}, "p1");
    expect((await deleteAccount({ confirm: "BORRAR" }, d)).status).toBeGreaterThanOrEqual(400);
    expect(calls).toEqual(["portfolio:p1"]);
  });

  it("sin service_role responde 500 sin tocar nada", async () => {
    const { d, calls } = deps({ deleteAuthUser: null });
    expect((await deleteAccount({ confirm: "BORRAR" }, d)).status).toBe(500);
    expect(calls).toEqual([]);
  });

  it("con un token inválido responde 401", async () => {
    const { d, calls } = deps({ currentUserId: vi.fn(async () => null) });
    expect((await deleteAccount({ confirm: "BORRAR" }, d)).status).toBe(401);
    expect(calls).toEqual([]);
  });
});
