// Chat con IA sobre el portfolio (tarea 5.18, issue #99). El usuario pregunta
// en lenguaje natural ("¿cuánto gané con ETH este año?") y el LLM responde
// usando solo datos que calculó el backend: las métricas del dashboard, las
// posiciones y las ganancias realizadas por año y activo. Igual que el
// insight (RN-33), si la respuesta trae un número que no está en los datos
// se descarta: la IA no inventa cifras. No se guarda la conversación.

import { z } from "zod";
import { ACTIONS_PROMPT, parseModelAction, resolveAction, type ProposedAction } from "./chat-actions";
import { getDashboard, type PriceRow, type PriceStore } from "./dashboard";
import { buildInsightContext, numbersNotInContext, type ChatMessage, type Llm } from "./insights";
import type { OperationsStore } from "./operations";
import type { PortfolioStore } from "./portfolios";
import type { Asset } from "./prices";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";
import { formalRewriteRequest, informalWords } from "./tone";

export interface ChatDeps {
  portfolios: PortfolioStore;
  prices: PriceStore;
  refresh?: (assets: Asset[], cached: PriceRow[]) => Promise<PriceRow[]>;
  operations: OperationsStore;
  llm: Llm | null;
  now?: () => Date;
  onError: (error: unknown) => void;
}

export type ChatState = "ok" | "no_disponible" | "no_verificado" | "accion";

export interface ChatAnswer {
  state: ChatState;
  answer: string;
  // Con state "accion": lo que se haría si el usuario confirma (tarea 5.41).
  action?: ProposedAction;
}

const MAX_HISTORY = 6;
const bodySchema = z
  .object({
    question: z.string().trim().min(2, { message: "Escribí una pregunta" }).max(300, { message: "La pregunta admite hasta 300 caracteres" }),
    // Turnos anteriores para que el chat tenga memoria corta.
    history: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1200) }).strict())
      .max(MAX_HISTORY)
      .default([]),
  })
  .strict();

const idSchema = z.uuid({ message: "portfolioId debe ser un UUID" });
const MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudo responder la pregunta" };

const UNAVAILABLE = "No puedo responder en este momento: el servicio de IA no está disponible. Por favor, intente nuevamente en unos minutos.";
const UNVERIFIED =
  "No pude elaborar una respuesta usando solo sus datos, así que prefiero no darle un número que podría ser incorrecto. Por favor, intente formular la pregunta de otra manera.";

const SYSTEM_PROMPT = `Usted es el asistente profesional de StonksView y responde preguntas sobre el portfolio del usuario.
Reglas:
1. Registro formal obligatorio, aunque el usuario escriba de manera informal: español neutro y trato de "usted" ("su portfolio", "usted tiene", "le informo"). Está prohibido el voseo y el tuteo ("vos", "tenés", "tu", "te"), las muletillas ("che", "mirá", "dale") y los emojis. De 1 a 4 oraciones, como máximo 90 palabras, sin títulos ni listas. Las preguntas de "faltan_datos" también van de "usted" ("¿A qué precio vendió?").
2. Use solo números que aparezcan en el JSON de datos, tal cual o redondeados. No calcule números nuevos (nada de sumas, restas, promedios ni proyecciones).
3. Si la respuesta no está en los datos, indique que no cuenta con ese dato y qué sí puede responder. No invente.
4. "Este año" es el año de "hoy" en los datos. Las ganancias realizadas salen de las ventas; las no realizadas, de las posiciones actuales.
5. No dé consejos de compra o venta ni recomendaciones de inversión.
${ACTIONS_PROMPT}`;

export async function askPortfolio(portfolioId: unknown, body: unknown, deps: ChatDeps): Promise<Outcome<ChatAnswer>> {
  const id = idSchema.safeParse(portfolioId);
  if (!id.success) return invalidRequest("El portfolio no es válido", id.error);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return invalidRequest("La pregunta no es válida", parsed.error);
  const now = (deps.now ?? (() => new Date()))();

  try {
    const dashboard = await getDashboard({ portfolioId: id.data }, deps.portfolios, deps.prices, deps.onError, deps.refresh);
    if (dashboard.status !== 200) return dashboard as Outcome<never>;
    const sales = await deps.operations.listSales(id.data);
    if (sales.error) return mapRpcError(sales.error, MESSAGES, deps.onError);

    const context = buildChatContext(dashboard.body, sales.data, now);
    if (!deps.llm) return { status: 200, body: { state: "no_disponible", answer: UNAVAILABLE } };

    let text: string;
    try {
      text = (await deps.llm(buildChatPrompt(context, parsed.data.question, parsed.data.history))).trim();
    } catch (error) {
      deps.onError(error);
      return { status: 200, body: { state: "no_disponible", answer: UNAVAILABLE } };
    }

    // Acción propuesta (tarea 5.41): se valida y se devuelve para confirmar.
    const action = parseModelAction(text);
    if (action) {
      const { metrics, portfolio } = dashboard.body;
      const resolution = resolveAction(action, {
        portfolioId: id.data,
        currency: portfolio.baseCurrency,
        today: context.hoy,
        positions: metrics.positions,
        sources: metrics.bySource,
      });
      if (resolution.kind === "message") return { status: 200, body: { state: "ok", answer: resolution.text } };
      return {
        status: 200,
        body: { state: "accion", answer: resolution.proposal.summary, action: resolution.proposal.action },
      };
    }

    // Tono formal: si la respuesta sale con voseo o tuteo, se pide una
    // reescritura; si sigue informal, no se muestra.
    const informal = informalWords(text);
    if (informal.length > 0) {
      try {
        text = (
          await deps.llm([
            ...buildChatPrompt(context, parsed.data.question, parsed.data.history),
            { role: "assistant", content: text },
            { role: "user", content: formalRewriteRequest(informal) },
          ])
        ).trim();
      } catch (error) {
        deps.onError(error);
        return { status: 200, body: { state: "no_disponible", answer: UNAVAILABLE } };
      }
      if (informalWords(text).length > 0) {
        deps.onError(new Error(`Respuesta del chat descartada: tono informal (${informalWords(text).join(", ")})`));
        return { status: 200, body: { state: "no_verificado", answer: UNVERIFIED } };
      }
    }

    const unknown = numbersNotInContext(text, context as never);
    if (!text || unknown.length > 0) {
      deps.onError(new Error(`Respuesta del chat descartada: números fuera de los datos (${unknown.join(", ")})`));
      return { status: 200, body: { state: "no_verificado", answer: UNVERIFIED } };
    }
    return { status: 200, body: { state: "ok", answer: text } };
  } catch (error) {
    deps.onError(error);
    return internalError(MESSAGES.internal);
  }
}

const round2 = (n: number) => n.toFixed(2);

export type ChatContext = ReturnType<typeof buildChatContext>;

export function buildChatContext(
  dashboard: { metrics: Parameters<typeof buildInsightContext>[0]; portfolio: { baseCurrency: string; name: string } },
  sales: Array<{ symbol: string; quantity: string; proceeds: string; cost_basis: string; realized_gain: string; sold_at: string }>,
  now: Date,
) {
  const { metrics, portfolio } = dashboard;
  // Ganancia realizada por año y activo (ventas).
  const byYear = new Map<string, Map<string, { ventas: number; cantidad: number; ingresos: number; costo: number; ganancia: number }>>();
  for (const s of sales) {
    const year = s.sold_at.slice(0, 4);
    const assets = byYear.get(year) ?? new Map();
    const a = assets.get(s.symbol) ?? { ventas: 0, cantidad: 0, ingresos: 0, costo: 0, ganancia: 0 };
    a.ventas += 1;
    a.cantidad += Number(s.quantity);
    a.ingresos += Number(s.proceeds);
    a.costo += Number(s.cost_basis);
    a.ganancia += Number(s.realized_gain);
    assets.set(s.symbol, a);
    byYear.set(year, assets);
  }

  return {
    // Fecha de hoy en Argentina (UTC−3).
    hoy: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10),
    portfolio: portfolio.name,
    ...buildInsightContext(metrics, portfolio.baseCurrency),
    posiciones: metrics.positions.map((p) => ({
      simbolo: p.symbol,
      clase: p.assetClass,
      cantidad: Number(p.quantity).toString(),
      precio: p.price === null ? null : round2(Number(p.price)),
      valor: p.value === null ? null : round2(Number(p.value)),
      costoPromedio: p.averageCost === null ? null : round2(Number(p.averageCost)),
      gananciaNoRealizada: p.unrealizedGain === null ? null : round2(Number(p.unrealizedGain)),
      gananciaNoRealizadaPorcentaje: p.unrealizedGainPercent,
      sedes: p.lots.map((l) => l.sourceName),
    })),
    gananciasRealizadasPorAnio: [...byYear.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([anio, assets]) => {
        const list = [...assets.entries()].map(([simbolo, a]) => ({
          simbolo,
          ventas: a.ventas,
          cantidadVendida: a.cantidad.toString(),
          ingresos: round2(a.ingresos),
          costo: round2(a.costo),
          ganancia: round2(a.ganancia),
        }));
        return {
          anio,
          gananciaTotal: round2([...assets.values()].reduce((s, a) => s + a.ganancia, 0)),
          porActivo: list,
        };
      }),
  };
}

export function buildChatPrompt(context: ChatContext, question: string, history: Array<{ role: "user" | "assistant"; content: string }>): ChatMessage[] {
  return [
    { role: "system", content: `${SYSTEM_PROMPT}\n\nDatos del portfolio (JSON):\n${JSON.stringify(context)}` },
    // ChatMessage solo admite system/user: los turnos previos van como texto.
    ...history.map((h) => ({ role: "user" as const, content: h.role === "user" ? `Pregunta anterior: ${h.content}` : `Tu respuesta anterior: ${h.content}` })),
    { role: "user", content: question },
  ];
}
