import type { APIGatewayProxyEventV2, Context } from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import type { InsightStore } from "../core/insights";
import type { LlmSettingsRow, LlmSettingsStore } from "../core/llm-settings";
import type { PortfolioStore } from "../core/portfolios";
import { createHandler } from "./insights";
import { aesGcmCipher } from "./llm-settings";

const cipher = aesGcmCipher(Buffer.alloc(32, 7).toString("base64"));

// Store en memoria de la clave de IA de un usuario.
function memorySettings(initial: LlmSettingsRow | null = null) {
  let row = initial;
  const store: LlmSettingsStore = {
    get: vi.fn(async () => ({ data: row, error: null })),
    upsert: vi.fn(async (r: Omit<LlmSettingsRow, "updated_at">) => {
      row = { ...r, updated_at: "2026-11-30T12:00:00Z" };
      return { error: null };
    }),
    remove: vi.fn(async () => {
      row = null;
      return { error: null };
    }),
  };
  return { store, current: () => row };
}

const P = "11111111-1111-4111-8111-111111111111";

function stores(llmSettings: LlmSettingsStore = memorySettings().store) {
  const portfolios = {
    getPortfolio: vi.fn(async () => ({ data: { id: P, name: "x", base_currency: "USD", created_at: "t" }, error: null })),
    listHoldings: vi.fn(async () => ({ data: [], error: null })),
  } as unknown as PortfolioStore;
  const insights: InsightStore = {
    countSince: vi.fn(async () => ({ data: 0, error: null })),
    insert: vi.fn(),
    latest: vi.fn(async () => ({ data: null, error: null })),
    list: vi.fn(async () => ({ data: [], error: null })),
  };
  return { portfolios, prices: { pricesFor: vi.fn(async () => ({ data: [], error: null })) }, insights, llmSettings };
}

async function invoke(
  routeKey: string,
  token: string | null = "jwt",
  options: { settings?: LlmSettingsStore; body?: unknown; withKey?: boolean } = {},
) {
  const s = stores(options.settings);
  // Por defecto el usuario ya tiene clave: estos tests no prueban la IA.
  const resolver = options.withKey === false ? undefined : async () => ({ ok: true as const, llm: async () => "x" });
  const result = (await createHandler(() => s, cipher, resolver)(
    {
      routeKey,
      pathParameters: { portfolioId: P },
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      isBase64Encoded: false,
    } as unknown as APIGatewayProxyEventV2,
    {} as Context,
    () => undefined,
  )) as { statusCode: number; body: string };
  return { result, s };
}

describe("handler del insight", () => {
  it("pide sesión", async () => {
    expect((await invoke("POST /portfolios/{portfolioId}/insights", null)).result.statusCode).toBe(401);
  });

  it("GET latest devuelve null si no hay insights", async () => {
    const { result } = await invoke("GET /portfolios/{portfolioId}/insights/latest");
    expect(result).toMatchObject({ statusCode: 200, body: "null" });
  });

  it("POST sin tenencias valuadas responde 422", async () => {
    const { result, s } = await invoke("POST /portfolios/{portfolioId}/insights");
    expect(result.statusCode).toBe(422);
    expect(s.insights.insert).not.toHaveBeenCalled();
  });
});

describe("clave de IA del usuario", () => {
  it("sin clave, el insight y el chat responden 409 llm_key_missing", async () => {
    for (const route of ["POST /portfolios/{portfolioId}/insights", "POST /portfolios/{portfolioId}/chat"]) {
      const { result } = await invoke(route, "jwt", { withKey: false, body: { question: "hola" } });
      expect(result.statusCode).toBe(409);
      expect(JSON.parse(result.body)).toMatchObject({ error: "llm_key_missing" });
    }
  });

  it("guarda la clave cifrada y nunca la devuelve", async () => {
    const settings = memorySettings();
    const { result } = await invoke("POST /me/llm", "jwt", {
      settings: settings.store,
      body: { provider: "groq", model: "llama-3.1-8b-instant", apiKey: "gsk_clave_secreta_1234" },
    });
    expect(result.statusCode).toBe(200);
    expect(result.body).not.toContain("gsk_clave_secreta");
    expect(JSON.parse(result.body)).toMatchObject({
      configured: true,
      provider: "groq",
      model: "llama-3.1-8b-instant",
      keyLast4: "1234",
    });

    const stored = settings.current()!;
    expect(stored.api_key_ciphertext).not.toContain("gsk_clave_secreta");
    expect(cipher.decrypt(stored.api_key_ciphertext)).toBe("gsk_clave_secreta_1234");

    const read = await invoke("GET /me/llm", "jwt", { settings: settings.store });
    expect(read.result.body).not.toContain("ciphertext");
    expect(JSON.parse(read.result.body)).toMatchObject({ configured: true, keyLast4: "1234" });
  });

  it("con una clave guardada válida, el insight pasa el chequeo de la clave", async () => {
    const settings = memorySettings({
      provider: "gemini",
      model: null,
      api_key_ciphertext: cipher.encrypt("AIza_clave_del_usuario"),
      key_last4: "ario",
      updated_at: "t",
    });
    // Sin tenencias valuadas el insight no llega a llamar a la IA (422), pero
    // ya pasó por la clave: si faltara o fuera ilegible respondería 409.
    const { result } = await invoke("POST /portfolios/{portfolioId}/insights", "jwt", {
      settings: settings.store,
      withKey: false,
    });
    expect(result.statusCode).toBe(422);
  });

  it("si la clave no se puede descifrar, pide volver a cargarla", async () => {
    const settings = memorySettings({
      provider: "groq",
      model: null,
      api_key_ciphertext: "v1:basura",
      key_last4: "1234",
      updated_at: "t",
    });
    const { result } = await invoke("POST /portfolios/{portfolioId}/insights", "jwt", {
      settings: settings.store,
      withKey: false,
    });
    expect(result.statusCode).toBe(409);
    expect(JSON.parse(result.body)).toMatchObject({ error: "llm_key_unreadable" });
  });

  it("valida proveedor y clave, y permite cambiar el modelo sin reenviar la clave", async () => {
    const settings = memorySettings();
    const save = (body: unknown) => invoke("POST /me/llm", "jwt", { settings: settings.store, body });

    expect((await save({ provider: "openai", apiKey: "sk-1234567890" })).result.statusCode).toBe(400);
    expect((await save({ provider: "groq" })).result.statusCode).toBe(400);
    expect((await save({ provider: "groq", apiKey: "gsk_clave_secreta_1234", model: "x; rm -rf" })).result.statusCode).toBe(400);

    await save({ provider: "groq", apiKey: "gsk_clave_secreta_1234" });
    const changed = await save({ provider: "groq", model: "openai/gpt-oss-20b" });
    expect(JSON.parse(changed.result.body)).toMatchObject({ model: "openai/gpt-oss-20b", keyLast4: "1234" });
    // Cambiar de proveedor exige la clave del proveedor nuevo.
    expect((await save({ provider: "gemini" })).result.statusCode).toBe(400);
  });

  it("borra la clave", async () => {
    const settings = memorySettings({
      provider: "groq",
      model: null,
      api_key_ciphertext: "v1:x",
      key_last4: "1234",
      updated_at: "t",
    });
    const { result } = await invoke("DELETE /me/llm", "jwt", { settings: settings.store });
    expect(JSON.parse(result.body)).toMatchObject({ configured: false });
    expect(settings.current()).toBeNull();
  });

  it("sin clave maestra en el servidor, guardar y usar la IA responden 503", async () => {
    const s = stores();
    const call = async (routeKey: string, body: unknown) =>
      (await createHandler(() => s, null)(
        {
          routeKey,
          pathParameters: { portfolioId: P },
          headers: { authorization: "Bearer jwt" },
          body: JSON.stringify(body),
          isBase64Encoded: false,
        } as unknown as APIGatewayProxyEventV2,
        {} as Context,
        () => undefined,
      )) as { statusCode: number };
    expect((await call("POST /me/llm", { provider: "groq", apiKey: "gsk_clave_secreta_1234" })).statusCode).toBe(503);
    expect((await call("POST /portfolios/{portfolioId}/insights", {})).statusCode).toBe(503);
  });
});

describe("cifrado de la clave", () => {
  it("usa un IV distinto en cada cifrado y detecta alteraciones o otra clave maestra", () => {
    const a = cipher.encrypt("gsk_misma_clave");
    const b = cipher.encrypt("gsk_misma_clave");
    expect(a).not.toBe(b);
    expect(cipher.decrypt(a)).toBe("gsk_misma_clave");

    const raw = Buffer.from(a.slice(3), "base64");
    raw.writeUInt8(raw.readUInt8(raw.length - 1) ^ 1, raw.length - 1);
    expect(() => cipher.decrypt(`v1:${raw.toString("base64")}`)).toThrow();

    const other = aesGcmCipher(Buffer.alloc(32, 9).toString("base64"));
    expect(() => other.decrypt(a)).toThrow();
  });

  it("rechaza una clave maestra que no sea de 32 bytes", () => {
    expect(() => aesGcmCipher(Buffer.alloc(16).toString("base64"))).toThrow();
  });
});
