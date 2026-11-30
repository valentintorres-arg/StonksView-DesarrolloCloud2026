// Tabla income (migración 08, issue #95) contra Postgres con RLS: cada
// usuario ve, carga y borra solo los cobros de sus portfolios.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { insertPortfolio, USER_1, USER_2 } from "./fixtures";
import { createTestDb, type TestDb } from "./testdb";

let t: TestDb;
let p1: string;
let p2: string;

const INSERT =
  "insert into public.income (portfolio_id, symbol, asset_class, kind, amount, received_at) values ($1, 'KO', 'stock', 'dividend', $2, '2026-11-01')";

beforeAll(async () => {
  t = await createTestDb();
}, 60_000);

beforeEach(async () => {
  await t.reset();
  p1 = await insertPortfolio(t.db, USER_1, "Principal");
  p2 = await insertPortfolio(t.db, USER_2, "Ajeno");
});

describe("income con RLS", () => {
  it("el dueño carga y lee sus cobros; el otro usuario no los ve", async () => {
    await t.as(USER_1, (db) => db.query(INSERT, [p1, "12.5"]));
    const own = await t.as(USER_1, (db) => db.query<{ amount: string }>("select amount::text from public.income"));
    expect(own.rows).toEqual([{ amount: "12.5" }]);
    const foreign = await t.as(USER_2, (db) => db.query("select * from public.income"));
    expect(foreign.rows).toEqual([]);
  });

  it("no deja cargar un cobro en un portfolio ajeno", async () => {
    await expect(t.as(USER_1, (db) => db.query(INSERT, [p2, "1"]))).rejects.toThrow();
  });

  it("rechaza montos no positivos y tipos desconocidos", async () => {
    await expect(t.as(USER_1, (db) => db.query(INSERT, [p1, "0"]))).rejects.toThrow();
    await expect(
      t.as(USER_1, (db) =>
        db.query(
          "insert into public.income (portfolio_id, symbol, asset_class, kind, amount, received_at) values ($1, 'KO', 'stock', 'regalo', 1, '2026-11-01')",
          [p1],
        ),
      ),
    ).rejects.toThrow();
  });

  it("el otro usuario no puede borrar un cobro ajeno", async () => {
    await t.as(USER_1, (db) => db.query(INSERT, [p1, "5"]));
    const deleted = await t.as(USER_2, (db) => db.query("delete from public.income returning id"));
    expect(deleted.rows).toEqual([]);
    const left = await t.db.query("select * from public.income");
    expect(left.rows).toHaveLength(1);
  });
});
