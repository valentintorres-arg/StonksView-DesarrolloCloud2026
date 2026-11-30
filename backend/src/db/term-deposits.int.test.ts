// Tabla term_deposits y settle_term_deposit (migración 10, issue #171) contra
// Postgres con RLS: cada usuario ve y carga solo sus plazos fijos y FCI, y la
// liquidación al vencer registra el interés una sola vez.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { insertLot, insertPortfolio, USER_1, USER_2 } from "./fixtures";
import { createTestDb, sqlState, type TestDb } from "./testdb";

let t: TestDb;
let p1: string;
let p2: string;

const INSERT =
  "insert into public.term_deposits (portfolio_id, kind, currency, amount, tna, start_date, maturity_date, source_name) " +
  "values ($1, $2, 'ARS', 1000000, 36.5, '2026-11-01', $3, 'Banco Nación') returning id";

beforeAll(async () => {
  t = await createTestDb();
}, 60_000);

beforeEach(async () => {
  await t.reset();
  p1 = await insertPortfolio(t.db, USER_1, "Principal");
  p2 = await insertPortfolio(t.db, USER_2, "Ajeno");
});

describe("term_deposits con RLS", () => {
  it("el dueño carga y lee; el otro usuario no los ve ni puede cargar en un portfolio ajeno", async () => {
    await t.as(USER_1, (db) => db.query(INSERT, [p1, "plazo_fijo", "2026-12-01"]));
    const own = await t.as(USER_1, (db) => db.query<{ source_type: string }>("select source_type from public.term_deposits"));
    expect(own.rows).toEqual([{ source_type: "bank" }]);
    const foreign = await t.as(USER_2, (db) => db.query("select * from public.term_deposits"));
    expect(foreign.rows).toEqual([]);
    await expect(t.as(USER_1, (db) => db.query(INSERT, [p2, "plazo_fijo", "2026-12-01"]))).rejects.toThrow();
  });

  it("exige vencimiento en plazo fijo y lo prohíbe en FCI", async () => {
    expect(await sqlState(t.as(USER_1, (db) => db.query(INSERT, [p1, "plazo_fijo", null])))).toBe("23514");
    expect(await sqlState(t.as(USER_1, (db) => db.query(INSERT, [p1, "fci", "2026-12-01"])))).toBe("23514");
    expect(await sqlState(t.as(USER_1, (db) => db.query(INSERT, [p1, "fci", null])))).toBeNull();
  });

  it("holdings acepta sedes de tipo bank", async () => {
    await insertLot(t.db, p1, { quantity: "1", costBasis: "1", sourceType: "bank", sourceName: "Galicia" });
  });
});

describe("settle_term_deposit", () => {
  it("registra el interés en income una sola vez y solo la service_role puede llamarla", async () => {
    const { rows } = await t.as(USER_1, (db) => db.query<{ id: string }>(INSERT, [p1, "plazo_fijo", "2026-12-01"]));
    const id = rows[0]!.id;
    const call = "select public.settle_term_deposit($1, 29, '2026-12-01', 'PF-ARS') as ok";

    expect(await sqlState(t.as(USER_1, (db) => db.query(call, [id])))).toBe("42501");

    const first = await t.db.query<{ ok: boolean }>(call, [id]);
    const second = await t.db.query<{ ok: boolean }>(call, [id]);
    expect([first.rows[0]!.ok, second.rows[0]!.ok]).toEqual([true, false]);

    const income = await t.as(USER_1, (db) =>
      db.query<{ kind: string; amount: string; symbol: string }>("select kind, amount::text, symbol from public.income"),
    );
    expect(income.rows).toEqual([{ kind: "interest", amount: "29", symbol: "PF-ARS" }]);
  });

  it("borrar el portfolio borra también sus depósitos", async () => {
    await t.as(USER_1, (db) => db.query(INSERT, [p1, "fci", null]));
    await t.as(USER_1, (db) => db.query("select public.delete_portfolio($1)", [p1]));
    const left = await t.db.query("select * from public.term_deposits");
    expect(left.rows).toEqual([]);
  });
});
