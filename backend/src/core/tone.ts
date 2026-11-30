// Tono formal de la IA (insight y chat). El prompt pide trato de "usted",
// pero los modelos a veces contestan con voseo o muletillas ("che", "tenés"),
// sobre todo si el usuario escribe informal. Antes de devolver una
// respuesta se revisa con informalWords; si tiene, se le pide al modelo una
// sola vez que la reescriba (withFormalTone).

import type { ChatMessage, Llm } from "./insights";

// Palabras que delatan voseo, tuteo o registro coloquial. Se buscan como
// palabras enteras (también con tilde), sin distinguir mayúsculas.
const INFORMAL = [
  "che",
  "vos",
  "tú",
  "tu",
  "tus",
  "te",
  "ti",
  "contigo",
  "tuyo",
  "tuya",
  "tuyos",
  "tuyas",
  "tenés",
  "querés",
  "podés",
  "sabés",
  "sos",
  "estás",
  "hacés",
  "decís",
  "vendiste",
  "compraste",
  "tienes",
  "quieres",
  "puedes",
  "eres",
  "mirá",
  "fijate",
  "fíjate",
  "dale",
  "ojo",
  "boludo",
  "posta",
  "re",
  "onda",
];

const INFORMAL_RE = new RegExp(`(?<!\\p{L})(${INFORMAL.join("|")})(?!\\p{L})`, "giu");

export function informalWords(text: string): string[] {
  return [...new Set([...text.matchAll(INFORMAL_RE)].map((m) => m[1]!.toLowerCase()))];
}

export const formalRewriteRequest = (words: string[]) =>
  `Su respuesta anterior usa un registro informal (${words.join(", ")}). Reescríbala completa en tono formal, con trato de "usted", ` +
  "en español neutro, sin voseo, tuteo, muletillas ni emojis. Mantenga exactamente los mismos datos y números, y no agregue información.";

// Pide la respuesta y, si sale informal, una reescritura formal. Devuelve el
// texto final y si quedó formal. No reintenta más de una vez: cada llamada
// cuesta tiempo y cupo del usuario.
export async function withFormalTone(llm: Llm, messages: ChatMessage[]): Promise<{ text: string; formal: boolean }> {
  const first = (await llm(messages)).trim();
  const words = informalWords(first);
  if (words.length === 0) return { text: first, formal: true };
  const second = (
    await llm([...messages, { role: "assistant", content: first }, { role: "user", content: formalRewriteRequest(words) }])
  ).trim();
  return { text: second, formal: informalWords(second).length === 0 };
}
