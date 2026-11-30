// delete_portfolio (migración 07, issue #91) contra Postgres con RLS: borra
// el portfolio con todas sus filas dependientes, incluidas transferencias y
// ventas (que el usuario no puede borrar por RLS), y no toca lo ajeno.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deletePortfolio, renamePortfolio } from "../core/portfolios";
import { insertLot, insertPortfolio, USER_1, USER_2 } from "./fixtures";
import { sqlPortfolioStore } from "./sql-store";
import { createTestDb, type TestDb } from "./testdb";

let t: TestDb;
let p1: string;
let other: string;
const noop = () => undefined;

const TABLES = ["holdings", "transactions", "transfers", "sales", "snapshots", "price_alerts", "ai_insights", "income"] as const;

async function counts(portfolioId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of [...TABLES, "portfolios"]) {
    const column = table === "portfolios" ? "id" : "portfolio_id";
    const { rows } = await t.db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${column} = $1`, [
      portfolioId,
    ]);
    out[table] = rows[0]!.n;
  }
  return out;
}

// Un portfolio con algo en cada tabla: lote, transferencia, venta, foto,
// alerta e insight.
async function fill(portfolioId: string, userId: string) {
  const lot = await insertLot(t.db, portfolioId, { symbol: "BTC", quantity: "1", costBasis: "40000", sourceName: "Binance" });
  await t.as(userId, async (db) => {
    await db.query("select public.transfer_holding($1, 0.4, 'Ledger', 'wallet')", [lot]);
    await db.query("select public.sell_holding($1, 'BTC', 'crypto', 0.1, 60000, 'fifo', now(), null)", [portfolioId]);
  });
  await t.db.query(
    "insert into public.snapshots (portfolio_id, total_value, total_cost_basis, by_asset_class, holdings) values ($1, 1, 1, '[]', '[]')",
    [portfolioId],
  );
  await t.db.query(
    "insert into public.price_alerts (user_id, portfolio_id, symbol, asset_class, condition, target_price) values ($1, $2, 'BTC', 'crypto', 'above', 1)",
    [userId, portfolioId],
  );
  await t.db.query("insert into public.ai_insights (portfolio_id, contexto_enviado) values ($1, '{}')", [portfolioId]);
  await t.db.query(
    "insert into public.income (user_id, portfolio_id, symbol, asset_class, kind, amount, received_at) values ($1, $2, 'BTC', 'crypto', 'staking', 10, current_date)",
    [userId, portfolioId],
  );
}

beforeAll(async () => {
  t = await createTestDb();
}, 60_000);

beforeEach(async () => {
  await t.reset();
  p1 = await insertPortfolio(t.db, USER_1, "Principal");
  other = await insertPortfolio(t.db, USER_2, "Ajeno");
  await fill(p1, USER_1);
  await fill(other, USER_2);
});

describe("delete_portfolio", () => {
  it("borra el portfolio y todo lo suyo, sin tocar el de otro usuario", async () => {
    const before = await counts(p1);
    expect(Object.values(before).every((n) => n > 0)).toBe(true);
    const otherBefore = await counts(other);

    expect(await deletePortfolio(p1, sqlPortfolioStore(t, USER_1), noop)).toEqual({ status: 204, body: null });

    expect(Object.values(await counts(p1)).every((n) => n === 0)).toBe(true);
    expect(await counts(other)).toEqual(otherBefore);
  });

  it("no deja borrar un portfolio ajeno: 404 y no se borra nada", async () => {
    const before = await counts(other);
    expect((await deletePortfolio(other, sqlPortfolioStore(t, USER_1), noop)).status).toBe(404);
    expect(await counts(other)).toEqual(before);
  });
});

describe("renamePortfolio", () => {
  it("renombra el propio y da 404 con el ajeno", async () => {
    const ok = await renamePortfolio(p1, { name: "  Largo plazo " }, sqlPortfolioStore(t, USER_1), noop);
    expect(ok).toMatchObject({ status: 200, body: { id: p1, name: "Largo plazo" } });
    expect((await renamePortfolio(other, { name: "x" }, sqlPortfolioStore(t, USER_1), noop)).status).toBe(404);
  });

  it("rechaza un nombre vacío o campos de más", async () => {
    const store = sqlPortfolioStore(t, USER_1);
    expect((await renamePortfolio(p1, { name: "  " }, store, noop)).status).toBe(400);
    expect((await renamePortfolio(p1, { name: "x", baseCurrency: "ARS" }, store, noop)).status).toBe(400);
  });
});
