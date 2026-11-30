import { describe, expect, it, vi } from "vitest";
import { chatCompletionLlm, DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL, GEMINI_URL, GROQ_URL, geminiLlm, groqLlm, llmFromEnv, llmFromOverride, parseLlmOverride } from "./groq";

const reply = (content: unknown, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

describe("groqLlm", () => {
  it("manda los mensajes al endpoint de chat con la API key y devuelve el texto", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => reply("Hola"));
    const llm = groqLlm("gsk_test", undefined, fetchMock as unknown as typeof fetch);

    expect(await llm([{ role: "user", content: "x" }])).toBe("Hola");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(GROQ_URL);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer gsk_test");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: DEFAULT_GROQ_MODEL, messages: [{ role: "user", content: "x" }] });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("tira error si Groq responde mal o vacío", async () => {
    await expect(groqLlm("k", "m", (async () => reply("x", 429)) as unknown as typeof fetch)([])).rejects.toThrow("429");
    await expect(groqLlm("k", "m", (async () => reply("  ")) as unknown as typeof fetch)([])).rejects.toThrow("vacía");
  });
});

describe("geminiLlm", () => {
  it("usa el endpoint compatible de Gemini con el modelo lite", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => reply("Hola"));
    const llm = geminiLlm("AIza_test", undefined, fetchMock as unknown as typeof fetch);

    expect(await llm([{ role: "user", content: "x" }])).toBe("Hola");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(GEMINI_URL);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer AIza_test");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: DEFAULT_GEMINI_MODEL });
  });

  it("incluye el mensaje de error del proveedor", async () => {
    const fail = (async () => new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 404 })) as unknown as typeof fetch;
    await expect(geminiLlm("k", "m", fail)([])).rejects.toThrow("Gemini respondió 404: model not found");
  });
});

describe("llmFromEnv", () => {
  it("elige Gemini, después Groq, y si no hay clave devuelve null", () => {
    expect(llmFromEnv({ GEMINI_API_KEY: "a", GROQ_API_KEY: "b" })).toBeTypeOf("function");
    expect(llmFromEnv({ GROQ_API_KEY: "b" })).toBeTypeOf("function");
    expect(llmFromEnv({})).toBeNull();
  });
});

describe("modelo elegido por el usuario", () => {
  it("valida el pedido y descarta lo inválido", () => {
    expect(parseLlmOverride({ provider: "gemini", model: "gemini-3.7-flash", apiKey: "AIza-una-clave-larga" })).toEqual({
      provider: "gemini",
      model: "gemini-3.7-flash",
      apiKey: "AIza-una-clave-larga",
    });
    expect(parseLlmOverride({ provider: "openai" })).toBeNull();
    expect(parseLlmOverride({ provider: "groq", model: "x; rm -rf", apiKey: "corta" })).toEqual({ provider: "groq", model: undefined, apiKey: undefined });
    expect(parseLlmOverride(null)).toBeNull();
  });

  it("usa la clave del usuario o, si no hay, la del servidor de ese proveedor", () => {
    expect(llmFromOverride({ provider: "groq", apiKey: "gsk_clave_del_usuario" }, {})).toBeTypeOf("function");
    expect(llmFromOverride({ provider: "gemini", model: "gemini-3.7-flash" }, { GEMINI_API_KEY: "server" })).toBeTypeOf("function");
    expect(llmFromOverride({ provider: "groq", model: "llama" }, { GEMINI_API_KEY: "server" })).toBeNull();
    expect(llmFromOverride(null)).toBeNull();
  });

  it("manda el modelo elegido con la clave del usuario", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => reply("ok"));
    const llm = chatCompletionLlm({ provider: "Groq", url: GROQ_URL, apiKey: "gsk_user", model: "llama-4", fetchImpl: fetchMock as unknown as typeof fetch });
    await llm([]);
    const [, init] = fetchMock.mock.calls[0]!;
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer gsk_user");
    expect(JSON.parse(init.body as string).model).toBe("llama-4");
  });
});
