import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "./insights";
import { informalWords, withFormalTone } from "./tone";

describe("informalWords", () => {
  it("detecta voseo, tuteo y muletillas", () => {
    expect(informalWords("Che, el 94 % de tu patrimonio está en BTC.")).toEqual(["che", "tu"]);
    expect(informalWords("Mirá, tenés casi todo en Binance.")).toEqual(["mirá", "tenés"]);
    expect(informalWords("¿A qué precio lo vendiste?")).toEqual(["vendiste"]);
  });

  it("no marca el registro formal", () => {
    expect(informalWords("El 94 % de su patrimonio está en BTC y usted tiene una sola sede.")).toEqual([]);
    expect(informalWords("La tenencia más relevante es ETH; le conviene revisar la concentración.")).toEqual([]);
  });

  it("busca palabras enteras: no confunde partes de otras palabras", () => {
    // "tu" dentro de "actual", "te" dentro de "tenencia", "re" dentro de "rendimiento".
    expect(informalWords("Su tenencia actual tiene un rendimiento estable.")).toEqual([]);
  });
});

describe("withFormalTone", () => {
  const prompt: ChatMessage[] = [{ role: "user", content: "x" }];

  it("si la respuesta ya es formal, no vuelve a llamar a la IA", async () => {
    const llm = vi.fn(async () => "Su patrimonio está concentrado en BTC.");
    expect(await withFormalTone(llm, prompt)).toEqual({ text: "Su patrimonio está concentrado en BTC.", formal: true });
    expect(llm).toHaveBeenCalledTimes(1);
  });

  it("si sale informal, pide una reescritura formal con la respuesta anterior", async () => {
    const llm = vi
      .fn<(m: ChatMessage[]) => Promise<string>>()
      .mockResolvedValueOnce("Che, tenés todo en BTC.")
      .mockResolvedValueOnce("Usted tiene todo su patrimonio en BTC.");
    expect(await withFormalTone(llm, prompt)).toEqual({ text: "Usted tiene todo su patrimonio en BTC.", formal: true });
    const second = llm.mock.calls[1]![0];
    expect(second.at(-2)).toEqual({ role: "assistant", content: "Che, tenés todo en BTC." });
    expect(second.at(-1)!.content).toContain("usted");
  });

  it("reintenta una sola vez y avisa si sigue informal", async () => {
    const llm = vi.fn(async () => "Che, mirá tu cartera.");
    expect(await withFormalTone(llm, prompt)).toMatchObject({ formal: false });
    expect(llm).toHaveBeenCalledTimes(2);
  });
});
