// Acciones desde el chat (tarea 5.41, issue #157).
//
// La IA no ejecuta nada. Cuando el usuario pide hacer algo ("avisame si BTC
// baja de 55.000"), el modelo responde un JSON con la acción; acá se valida
// con los mismos esquemas que los formularios, se completa con los datos del
// portfolio (clase del activo, lotes de la sede) y se devuelve una propuesta
// con un resumen legible. El frontend la muestra con Confirmar / Cancelar y,
// recién al confirmar, llama a las rutas de siempre (que vuelven a validar
// y aplican RLS).

import { z } from "zod";
import { createAlertSchema } from "./alerts";
import { compare, dec, sub, sum, toString } from "./decimal";
import { createIncomeSchema } from "./income";
import { createHoldingSchema } from "./portfolios";
import { ASSET_CLASSES, saleRequestSchema } from "./sales";
import { SOURCE_TYPES, transferRequestSchema } from "./transfers";

// ---------- Lo que puede pedir la IA ----------

const text = z.string().trim().min(1);
const num = z.union([z.string(), z.number()]).transform((v) => String(v).replace(",", "."));
const assetClass = z.enum(ASSET_CLASSES).optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

const modelActionSchema = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("crear_alerta"), simbolo: text, clase: assetClass, condicion: z.enum(["above", "below"]), precio: num }),
  z.object({
    accion: z.literal("registrar_venta"),
    simbolo: text,
    clase: assetClass,
    cantidad: num,
    precio: num,
    metodo: z.enum(["fifo", "lifo"]).optional(),
    sede: text.optional(),
    fecha: date,
  }),
  z.object({
    accion: z.literal("transferir"),
    simbolo: text,
    clase: assetClass,
    desde: text,
    hacia: text,
    cantidad: z.union([z.literal("todo"), num]),
    tipoDestino: z.enum(SOURCE_TYPES).optional(),
  }),
  z.object({
    accion: z.literal("cargar_lote"),
    simbolo: text,
    clase: assetClass,
    cantidad: num,
    costo: num.optional(),
    sede: text,
    tipoSede: z.enum(SOURCE_TYPES).optional(),
    fecha: date,
  }),
  z.object({ accion: z.literal("guardar_foto"), etiqueta: z.string().trim().max(80).optional() }),
  z.object({
    accion: z.literal("registrar_cobro"),
    simbolo: text,
    clase: assetClass,
    tipo: z.enum(["dividend", "staking", "interest"]),
    monto: num,
    fecha: date,
  }),
  z.object({ accion: z.literal("faltan_datos"), pregunta: text.max(300) }),
]);

export type ModelAction = z.infer<typeof modelActionSchema>;

export const ACTIONS_PROMPT = `
Además de responder, puede PROPONER acciones. Si el usuario pide hacer algo (crear una alerta, registrar una venta, transferir entre sedes, cargar una compra, guardar una foto del patrimonio o registrar un dividendo/staking/interés), responda SOLO con un objeto JSON, sin texto alrededor, con una de estas formas:
{"accion":"crear_alerta","simbolo":"BTC","condicion":"below","precio":"55000"}
{"accion":"registrar_venta","simbolo":"ETH","cantidad":"0.1","precio":"3200","sede":"Binance","metodo":"fifo"}
{"accion":"transferir","simbolo":"BTC","desde":"Binance","hacia":"Ledger","cantidad":"todo","tipoDestino":"wallet"}
{"accion":"cargar_lote","simbolo":"BTC","clase":"crypto","cantidad":"0.5","costo":"60000","sede":"Ledger","tipoSede":"wallet"}
{"accion":"guardar_foto","etiqueta":"Fin de mes"}
{"accion":"registrar_cobro","simbolo":"KO","clase":"stock","tipo":"dividend","monto":"12.5"}
{"accion":"faltan_datos","pregunta":"¿A qué precio vendió?"}
Reglas de las acciones: "condicion" es "above" (sube de) o "below" (baja de). Números con punto decimal y sin separador de miles. "clase" es crypto, stock, etf, cedear, forex u other; si el activo ya está en las posiciones puede omitirla. "fecha" es AAAA-MM-DD y se omite si es hoy. "tipoSede"/"tipoDestino" es exchange, wallet, broker u other. Si falta un dato obligatorio (cantidad, precio, sede), use "faltan_datos" con la pregunta, en trato de "usted". Nunca invente datos que el usuario no dijo. Usted no ejecuta nada: el usuario confirma antes.`;

// Saca el JSON de la respuesta del modelo (puede venir entre ```json ```).
export function parseModelAction(raw: string): ModelAction | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = modelActionSchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---------- Propuesta validada ----------

export type ProposedAction =
  | { type: "alert"; payload: { symbol: string; assetClass: string; condition: "above" | "below"; targetPrice: string } }
  | {
      type: "sale";
      payload: { symbol: string; assetClass: string; quantity: string; salePrice: string; method: "fifo" | "lifo"; sourceName?: string; soldAt?: string };
    }
  | { type: "transfer"; payload: Array<{ fromHoldingId: string; quantity: string; toSourceName: string; toSourceType?: string }> }
  | {
      type: "holding";
      payload: {
        symbol: string;
        assetClass: string;
        quantity: string;
        costBasis: string | null;
        fee: null;
        sourceType: string;
        sourceName: string;
        acquiredAt: string | null;
        lockupExpiry: null;
        ratio: null;
        notes: string;
      };
    }
  | { type: "snapshot"; payload: { label?: string } }
  | { type: "income"; payload: { symbol: string; assetClass: string; kind: "dividend" | "staking" | "interest"; amount: string; receivedAt: string } };

export interface Proposal {
  action: ProposedAction;
  summary: string;
}

export interface ActionContext {
  portfolioId: string;
  currency: string;
  today: string;
  positions: Array<{ symbol: string; assetClass: string; lots: Array<{ id: string; sourceName: string; quantity: string }> }>;
  sources: Array<{ sourceName: string; sourceType: string }>;
}

export type Resolution = { kind: "proposal"; proposal: Proposal } | { kind: "message"; text: string };

const n = (value: string, digits = 8) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: digits }).format(Number(value));
const money = (value: string, currency: string) => `${currency === "USD" ? "US$" : currency} ${n(value, 2)}`;
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const KIND_LABEL = { dividend: "dividendo", staking: "staking", interest: "interés" } as const;
const sameSource = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Faltan datos";
}

// La clase que dijo el modelo, o la del activo en las posiciones.
function resolveClass(symbol: string, given: string | undefined, ctx: ActionContext): string | null {
  if (given) return given;
  const matches = [...new Set(ctx.positions.filter((p) => p.symbol === symbol).map((p) => p.assetClass))];
  return matches.length === 1 ? matches[0]! : null;
}

export function resolveAction(action: ModelAction, ctx: ActionContext): Resolution {
  if (action.accion === "faltan_datos") return { kind: "message", text: action.pregunta };
  if (action.accion === "guardar_foto") {
    return {
      kind: "proposal",
      proposal: {
        action: { type: "snapshot", payload: action.etiqueta ? { label: action.etiqueta } : {} },
        summary: `Guardar una foto del patrimonio${action.etiqueta ? ` con la etiqueta "${action.etiqueta}"` : ""}.`,
      },
    };
  }

  const symbol = action.simbolo.toUpperCase();
  const cls = resolveClass(symbol, action.clase, ctx);
  if (!cls) return { kind: "message", text: `¿${symbol} es cripto, acción, ETF, CEDEAR u otra cosa?` };

  switch (action.accion) {
    case "crear_alerta": {
      const parsed = createAlertSchema.safeParse({ symbol, assetClass: cls, condition: action.condicion, targetPrice: action.precio });
      if (!parsed.success) return { kind: "message", text: `No puedo armar la alerta: ${firstIssue(parsed.error)}.` };
      const { condition, targetPrice } = parsed.data;
      return {
        kind: "proposal",
        proposal: {
          action: { type: "alert", payload: { symbol, assetClass: cls, condition, targetPrice } },
          summary: `Crear una alerta: avisarle cuando ${symbol} ${condition === "above" ? "suba de" : "baje de"} ${money(targetPrice, ctx.currency)}.`,
        },
      };
    }

    case "registrar_venta": {
      const method = action.metodo ?? "fifo";
      const parsed = saleRequestSchema.safeParse({
        portfolioId: ctx.portfolioId,
        symbol,
        assetClass: cls,
        quantity: action.cantidad,
        salePrice: action.precio,
        method,
        ...(action.fecha ? { soldAt: `${action.fecha}T12:00:00-03:00` } : {}),
        ...(action.sede ? { sourceName: action.sede } : {}),
      });
      if (!parsed.success) return { kind: "message", text: `No puedo armar la venta: ${firstIssue(parsed.error)}.` };
      const lots = lotsOf(ctx, symbol, cls, action.sede);
      const held = toString(sum(lots.map((l) => l.quantity)));
      if (compare(held, parsed.data.quantity) < 0) {
        return {
          kind: "message",
          text: `La cantidad no alcanza: usted tiene ${n(held)} ${symbol}${action.sede ? ` en ${action.sede}` : ""} y desea vender ${n(parsed.data.quantity)}.`,
        };
      }
      const { quantity, salePrice, soldAt, sourceName } = parsed.data;
      return {
        kind: "proposal",
        proposal: {
          action: { type: "sale", payload: { symbol, assetClass: cls, quantity, salePrice, method, ...(sourceName ? { sourceName } : {}), ...(soldAt ? { soldAt } : {}) } },
          summary: `Registrar una venta de ${n(quantity)} ${symbol} a ${money(salePrice, ctx.currency)}${sourceName ? ` en ${sourceName}` : ""}, método ${method.toUpperCase()}${action.fecha ? `, el ${day(action.fecha)}` : ""}.`,
        },
      };
    }

    case "transferir": {
      if (sameSource(action.desde, action.hacia)) return { kind: "message", text: "La sede de origen y la de destino son la misma." };
      const lots = lotsOf(ctx, symbol, cls, action.desde);
      const held = toString(sum(lots.map((l) => l.quantity)));
      if (lots.length === 0 || compare(held, 0) <= 0) return { kind: "message", text: `Usted no tiene ${symbol} en ${action.desde}.` };
      let wanted: string;
      if (action.cantidad === "todo") wanted = held;
      else {
        const parsedQty = transferRequestSchema.shape.quantity.safeParse(action.cantidad);
        if (!parsedQty.success) return { kind: "message", text: `No puedo armar la transferencia: ${firstIssue(parsedQty.error)}.` };
        wanted = parsedQty.data;
      }
      if (compare(held, wanted) < 0) {
        return { kind: "message", text: `La cantidad no alcanza: usted tiene ${n(held)} ${symbol} en ${action.desde} y desea transferir ${n(wanted)}.` };
      }
      // Se reparte entre los lotes de la sede, en orden, hasta cubrir la cantidad.
      const transfers: Array<{ fromHoldingId: string; quantity: string; toSourceName: string; toSourceType?: string }> = [];
      let left = dec(wanted);
      for (const lot of lots) {
        if (compare(left, 0) <= 0) break;
        const take = compare(lot.quantity, left) <= 0 ? dec(lot.quantity) : left;
        transfers.push({
          fromHoldingId: lot.id,
          quantity: toString(take),
          toSourceName: action.hacia.trim(),
          ...(action.tipoDestino ? { toSourceType: action.tipoDestino } : {}),
        });
        left = sub(left, take);
      }
      return {
        kind: "proposal",
        proposal: {
          action: { type: "transfer", payload: transfers },
          summary: `Transferir ${n(wanted)} ${symbol} de ${lots[0]!.sourceName} a ${action.hacia.trim()}${transfers.length > 1 ? ` (${transfers.length} lotes)` : ""}.`,
        },
      };
    }

    case "cargar_lote": {
      const parsed = createHoldingSchema.safeParse({
        symbol,
        assetClass: cls,
        quantity: action.cantidad,
        costBasis: action.costo ?? null,
        sourceType: action.tipoSede ?? sourceTypeOf(ctx, action.sede) ?? "exchange",
        sourceName: action.sede,
        acquiredAt: action.fecha ?? null,
      });
      if (!parsed.success) return { kind: "message", text: `No puedo cargar el lote: ${firstIssue(parsed.error)}.` };
      const h = parsed.data;
      return {
        kind: "proposal",
        proposal: {
          action: {
            type: "holding",
            payload: {
              symbol,
              assetClass: cls,
              quantity: h.quantity,
              costBasis: h.costBasis ?? null,
              fee: null,
              sourceType: h.sourceType,
              sourceName: h.sourceName,
              acquiredAt: h.acquiredAt ?? null,
              lockupExpiry: null,
              ratio: null,
              notes: "Cargado desde el chat",
            },
          },
          summary: `Cargar un lote de ${n(h.quantity)} ${symbol}${h.costBasis ? ` a ${money(h.costBasis, ctx.currency)} por unidad` : " sin costo"} en ${h.sourceName}${h.acquiredAt ? `, comprado el ${day(h.acquiredAt)}` : ""}.`,
        },
      };
    }

    case "registrar_cobro": {
      const receivedAt = action.fecha ?? ctx.today;
      const parsed = createIncomeSchema(new Date(`${ctx.today}T23:00:00-03:00`)).safeParse({
        symbol,
        assetClass: cls,
        kind: action.tipo,
        amount: action.monto,
        receivedAt,
      });
      if (!parsed.success) return { kind: "message", text: `No puedo registrar el cobro: ${firstIssue(parsed.error)}.` };
      const { amount, kind } = parsed.data;
      return {
        kind: "proposal",
        proposal: {
          action: { type: "income", payload: { symbol, assetClass: cls, kind, amount, receivedAt } },
          summary: `Registrar un cobro de ${KIND_LABEL[kind]} de ${money(amount, ctx.currency)} por ${symbol}, el ${day(receivedAt)}.`,
        },
      };
    }
  }
}

function lotsOf(ctx: ActionContext, symbol: string, assetClass: string, source?: string) {
  return ctx.positions
    .filter((p) => p.symbol === symbol && p.assetClass === assetClass)
    .flatMap((p) => p.lots)
    .filter((l) => !source || sameSource(l.sourceName, source));
}

// Si la sede ya existe en el portfolio se usa su tipo.
function sourceTypeOf(ctx: ActionContext, source: string): string | undefined {
  return ctx.sources.find((s) => sameSource(s.sourceName, source))?.sourceType;
}
