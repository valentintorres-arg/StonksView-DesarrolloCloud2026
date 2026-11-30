// Clave de IA por usuario (09userllmsettings): cada usuario ve y cambia solo
// su propia fila, sin sesión no se accede, y la fila se borra con el usuario.

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { USER_1, USER_2 } from "./fixtures";
import { createTestDb, type TestDb } from "./testdb";

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
}, 60_000);

beforeEach(async () => {
  await t.db.exec("truncate public.user_llm_settings, auth.users cascade");
  await t.db.query("insert into auth.users (id) values ($1), ($2)", [USER_1, USER_2]);
  await t.db.query(
    `insert into public.user_llm_settings (user_id, provider, model, api_key_ciphertext, key_last4)
     values ($1, 'groq', null, 'v1:cifrada-1', '1111'), ($2, 'gemini', null, 'v1:cifrada-2', '2222')`,
    [USER_1, USER_2],
  );
});

const rows = (userId: string | null, sql: string, params: unknown[] = []) =>
  t.as(userId, async (db) => (await db.query(sql, params)).rows);

describe("user_llm_settings", () => {
  it("cada usuario lee solo su clave", async () => {
    expect(await rows(USER_1, "select key_last4 from public.user_llm_settings")).toEqual([{ key_last4: "1111" }]);
    expect(await rows(USER_2, "select key_last4 from public.user_llm_settings")).toEqual([{ key_last4: "2222" }]);
  });

  it("sin sesión no se accede", async () => {
    await expect(rows(null, "select 1 from public.user_llm_settings")).rejects.toThrow();
  });

  it("un usuario no puede pisar ni borrar la clave de otro", async () => {
    await rows(USER_1, "update public.user_llm_settings set key_last4 = 'xxxx' where user_id = $1", [USER_2]);
    await rows(USER_1, "delete from public.user_llm_settings where user_id = $1", [USER_2]);
    expect(await rows(USER_2, "select key_last4 from public.user_llm_settings")).toEqual([{ key_last4: "2222" }]);
    await expect(
      rows(
        USER_1,
        `insert into public.user_llm_settings (user_id, provider, api_key_ciphertext, key_last4)
         values ($1, 'groq', 'v1:x', '9999')`,
        [USER_2],
      ),
    ).rejects.toThrow();
  });

  it("valida proveedor y modelo", async () => {
    await expect(
      rows(USER_1, "update public.user_llm_settings set provider = 'openai'"),
    ).rejects.toThrow();
    await expect(
      rows(USER_1, "update public.user_llm_settings set model = 'x; drop table'"),
    ).rejects.toThrow();
  });

  it("se borra al borrar el usuario", async () => {
    await t.db.query("delete from auth.users where id = $1", [USER_1]);
    const left = await t.db.query("select user_id from public.user_llm_settings");
    expect(left.rows).toEqual([{ user_id: USER_2 }]);
  });
});
