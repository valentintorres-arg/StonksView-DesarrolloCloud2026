// Dividendos, staking e intereses cobrados (tarea 5.14, issue #95).
//
// Cada cobro se guarda en la moneda base del portfolio. El dashboard los suma
// al rendimiento: rendimiento total = ganancia no realizada + cobros.

import { z } from "zod";
import { add, isZero, percent, sum, toFixed, toString } from "./decimal";
import type { PortfolioStore, StoreResult } from "./portfolios";
import { decimalString, internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";
import { ASSET_CLASSES } from "./sales";

export const INCOME_KINDS = ["dividend", "staking", "interest"] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number];

export interface IncomeRow {
  id: string;
  portfolio_id: string;
  symbol: string;
  asset_class: string;
  kind: IncomeKind;
  amount: string;
  received_at: string;
  notes: string | null;
  created_at: string;
}

export type NewIncome = Omit<IncomeRow, "id" | "created_at">;

export interface IncomeStore {
  // Del más nuevo al más viejo.
  listIncome(portfolioId: string): Promise<StoreResult<IncomeRow[]>>;
  createIncome(input: NewIncome): Promise<StoreResult<IncomeRow>>;
  deleteIncome(id: string): Promise<StoreResult<boolean>>;
}

export interface Income {
  id: string;
  portfolioId: string;
  symbol: string;
  assetClass: string;
  kind: IncomeKind;
  amount: string;
  receivedAt: string;
  notes: string | null;
  createdAt: string;
}

export interface IncomeSummary {
  total: string;
  count: number;
  byKind: Array<{ kind: IncomeKind; total: string }>;
}

// Ganancia no realizada más los cobros, sobre el mismo costo base.
export interface TotalReturn {
  value: string;
  percent: string | null;
}

export const toIncome = (row: IncomeRow): Income => ({
  id: row.id,
  portfolioId: row.portfolio_id,
  symbol: row.symbol,
  assetClass: row.asset_class,
  kind: row.kind,
  amount: row.amount,
  receivedAt: row.received_at,
  notes: row.notes,
  createdAt: row.created_at,
});

export function summarizeIncome(rows: Array<Pick<IncomeRow, "kind" | "amount">>): IncomeSummary {
  return {
    total: toString(sum(rows.map((r) => r.amount))),
    count: rows.length,
    byKind: INCOME_KINDS.filter((kind) => rows.some((r) => r.kind === kind)).map((kind) => ({
      kind,
      total: toString(sum(rows.filter((r) => r.kind === kind).map((r) => r.amount))),
    })),
  };
}

export function totalReturn(unrealizedGain: string, costBasis: string, incomeTotal: string): TotalReturn {
  const value = add(unrealizedGain, incomeTotal);
  const pct = isZero(costBasis) ? null : percent(value, costBasis);
  return { value: toString(value), percent: pct === null ? null : toFixed(pct, 2) };
}

// Fecha de hoy en Argentina (UTC−3), para no aceptar cobros futuros.
function todayInArgentina(now: Date): string {
  return new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function createIncomeSchema(now: Date) {
  const today = todayInArgentina(now);
  return z
    .object({
      symbol: z.string().trim().min(1, { message: "El activo es obligatorio" }).max(20).toUpperCase(),
      assetClass: z.enum(ASSET_CLASSES, { message: "La clase de activo no es válida" }),
      kind: z.enum(INCOME_KINDS, { message: "El tipo de cobro no es válido" }),
      amount: decimalString({ min: "positive", label: "El monto" }),
      receivedAt: z.iso
        .date({ message: "La fecha debe tener formato AAAA-MM-DD" })
        .refine((d) => d <= today, { message: "La fecha no puede ser futura" }),
      notes: z.string().trim().max(200, { message: "La nota admite hasta 200 caracteres" }).nullable().optional(),
    })
    .strict();
}

type OnError = (error: unknown) => void;

const MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudieron leer los cobros" };
const CREATE_MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudo guardar el cobro" };
const DELETE_MESSAGES = { notFound: "El cobro no existe", internal: "No se pudo borrar el cobro" };
const idSchema = (label: string) => z.uuid({ message: `${label} debe ser un UUID` });

export async function listIncome(
  portfolioId: unknown,
  store: PortfolioStore,
  income: IncomeStore,
  onError: OnError,
): Promise<Outcome<{ items: Income[]; summary: IncomeSummary }>> {
  const id = idSchema("portfolioId").safeParse(portfolioId);
  if (!id.success) return invalidRequest("El pedido de cobros no es válido", id.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, MESSAGES, onError);
    if (!portfolio.data) return { status: 404, body: { error: "not_found", message: MESSAGES.notFound } };
    const rows = await income.listIncome(id.data);
    if (rows.error) return mapRpcError(rows.error, MESSAGES, onError);
    return { status: 200, body: { items: rows.data.map(toIncome), summary: summarizeIncome(rows.data) } };
  } catch (error) {
    onError(error);
    return internalError(MESSAGES.internal);
  }
}

export async function createIncome(
  portfolioId: unknown,
  body: unknown,
  store: PortfolioStore,
  income: IncomeStore,
  onError: OnError,
  now: Date = new Date(),
): Promise<Outcome<Income>> {
  const id = idSchema("portfolioId").safeParse(portfolioId);
  if (!id.success) return invalidRequest("El cobro no es válido", id.error);
  const parsed = createIncomeSchema(now).safeParse(body ?? {});
  if (!parsed.success) return invalidRequest("El cobro no es válido", parsed.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, CREATE_MESSAGES, onError);
    if (!portfolio.data) return { status: 404, body: { error: "not_found", message: CREATE_MESSAGES.notFound } };
    const { symbol, assetClass, kind, amount, receivedAt, notes } = parsed.data;
    const saved = await income.createIncome({
      portfolio_id: id.data,
      symbol,
      asset_class: assetClass,
      kind,
      amount,
      received_at: receivedAt,
      notes: notes || null,
    });
    if (saved.error) return mapRpcError(saved.error, CREATE_MESSAGES, onError);
    return { status: 201, body: toIncome(saved.data) };
  } catch (error) {
    onError(error);
    return internalError(CREATE_MESSAGES.internal);
  }
}

export async function deleteIncome(incomeId: unknown, income: IncomeStore, onError: OnError): Promise<Outcome<null>> {
  const id = idSchema("incomeId").safeParse(incomeId);
  if (!id.success) return invalidRequest("El pedido no es válido", id.error);
  try {
    const deleted = await income.deleteIncome(id.data);
    if (deleted.error) return mapRpcError(deleted.error, DELETE_MESSAGES, onError);
    if (!deleted.data) return { status: 404, body: { error: "not_found", message: DELETE_MESSAGES.notFound } };
    return { status: 204, body: null };
  } catch (error) {
    onError(error);
    return internalError(DELETE_MESSAGES.internal);
  }
}
