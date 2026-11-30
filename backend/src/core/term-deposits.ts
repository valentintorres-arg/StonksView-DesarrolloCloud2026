// Plazos fijos y FCI (issue #171).
//
// Interés simple sobre la TNA: valor devengado = monto × (1 + TNA/100/365 × días).
// En un plazo fijo los días corren desde la constitución hasta hoy o hasta el
// vencimiento, lo que llegue antes; en un FCI hasta hoy (es una estimación con
// la TNA cargada, no la cuotaparte real). Una vez liquidado (el interés ya está
// en Cobros) el plazo fijo vale solo su capital, para no contar dos veces el
// interés en el rendimiento total.
//
// En el dashboard cada depósito entra como un lote más (clase "other", símbolo
// "PLAZO FIJO" o "FCI") valuado en la moneda base con el dólar MEP si hace falta,
// así suma al patrimonio, a su sede y a la ganancia no realizada.

import { z } from "zod";
import { add, compare, dec, divide, mul, toString } from "./decimal";
import { convert, type FxRate } from "./fx";
import type { HoldingLot } from "./metrics";
import type { PortfolioStore, StoreResult } from "./portfolios";
import { decimalString, internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";
import { SOURCE_TYPES } from "./transfers";

export const TERM_DEPOSIT_KINDS = ["plazo_fijo", "fci"] as const;
export type TermDepositKind = (typeof TERM_DEPOSIT_KINDS)[number];
export const TERM_DEPOSIT_CURRENCIES = ["USD", "ARS"] as const;

export const TERM_DEPOSIT_SYMBOLS: Record<TermDepositKind, string> = { plazo_fijo: "PLAZO FIJO", fci: "FCI" };
export const TERM_DEPOSIT_ASSET_CLASS = "other";

const MS_PER_DAY = 86_400_000;

export interface TermDepositRow {
  id: string;
  portfolio_id: string;
  kind: TermDepositKind;
  currency: string;
  amount: string;
  tna: string;
  start_date: string;
  maturity_date: string | null;
  source_name: string;
  source_type: string;
  settled_at: string | null;
  notes: string | null;
  created_at: string;
}

export type NewTermDeposit = Omit<TermDepositRow, "id" | "created_at" | "settled_at">;
export type TermDepositPatch = Partial<NewTermDeposit>;

export interface TermDepositStore {
  listTermDeposits(portfolioId: string): Promise<StoreResult<TermDepositRow[]>>;
  getTermDeposit(id: string): Promise<StoreResult<TermDepositRow | null>>;
  createTermDeposit(input: NewTermDeposit): Promise<StoreResult<TermDepositRow>>;
  updateTermDeposit(id: string, patch: TermDepositPatch): Promise<StoreResult<TermDepositRow | null>>;
  deleteTermDeposit(id: string): Promise<StoreResult<boolean>>;
}

export interface TermDeposit {
  id: string;
  portfolioId: string;
  kind: TermDepositKind;
  currency: string;
  amount: string;
  tna: string;
  startDate: string;
  maturityDate: string | null;
  sourceName: string;
  sourceType: string;
  settledAt: string | null;
  notes: string | null;
  createdAt: string;
  // Calculados al día de hoy, en la divisa del depósito.
  accruedDays: number;
  interest: string;
  value: string;
  matured: boolean;
}

// Fecha de hoy en Argentina (UTC−3).
export function todayInArgentina(now: Date): string {
  return new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const dayNumber = (isoDate: string) => Math.floor(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / MS_PER_DAY);

type AccrualInput = Pick<TermDepositRow, "kind" | "amount" | "tna" | "start_date" | "maturity_date">;

// Días que generan interés al `today` (AAAA-MM-DD).
export function accruedDays(dep: Pick<AccrualInput, "start_date" | "maturity_date">, today: string): number {
  const end = dep.maturity_date && dep.maturity_date < today ? dep.maturity_date : today;
  return Math.max(0, dayNumber(end) - dayNumber(dep.start_date));
}

// Interés simple: monto × TNA/100 × días/365, a 2 decimales.
export function accruedInterest(dep: AccrualInput, today: string): string {
  const days = accruedDays(dep, today);
  const interest = divide(mul(mul(dep.amount, dep.tna), days), 36500, 2);
  return toString(interest ?? 0);
}

export function isMatured(dep: Pick<TermDepositRow, "kind" | "maturity_date">, today: string): boolean {
  return dep.kind === "plazo_fijo" && dep.maturity_date !== null && dep.maturity_date <= today;
}

// Valor actual en la divisa del depósito. Liquidado: solo el capital.
export function termDepositValue(dep: AccrualInput & Pick<TermDepositRow, "settled_at">, today: string): string {
  if (dep.settled_at) return toString(dec(dep.amount));
  return toString(add(dep.amount, accruedInterest(dep, today)));
}

export function toTermDeposit(row: TermDepositRow, today: string): TermDeposit {
  const interest = row.settled_at ? "0" : accruedInterest(row, today);
  return {
    id: row.id,
    portfolioId: row.portfolio_id,
    kind: row.kind,
    currency: row.currency,
    amount: row.amount,
    tna: row.tna,
    startDate: row.start_date,
    maturityDate: row.maturity_date,
    sourceName: row.source_name,
    sourceType: row.source_type,
    settledAt: row.settled_at,
    notes: row.notes,
    createdAt: row.created_at,
    accruedDays: accruedDays(row, today),
    interest,
    value: termDepositValue(row, today),
    matured: isMatured(row, today),
  };
}

// Lotes para el motor de métricas: cantidad = valor en la moneda base, precio 1
// y costo por unidad = capital / valor (así el costo total es el capital).
// Un depósito en otra divisa sin dólar MEP queda afuera (devuelto en `skipped`).
export function termDepositLots(
  rows: TermDepositRow[],
  baseCurrency: string,
  fx: FxRate | null,
  today: string,
): { lots: HoldingLot[]; skipped: TermDepositRow[] } {
  const lots: HoldingLot[] = [];
  const skipped: TermDepositRow[] = [];
  for (const row of rows) {
    const value = convert(termDepositValue(row, today), row.currency, baseCurrency, fx);
    const cost = convert(row.amount, row.currency, baseCurrency, fx);
    if (value === null || cost === null || compare(value, 0) <= 0) {
      skipped.push(row);
      continue;
    }
    lots.push({
      id: row.id,
      symbol: TERM_DEPOSIT_SYMBOLS[row.kind],
      assetClass: TERM_DEPOSIT_ASSET_CLASS,
      quantity: value,
      costBasis: toString(divide(cost, value, 18) ?? 0),
      fee: null,
      sourceName: row.source_name,
      sourceType: row.source_type,
    });
  }
  return { lots, skipped };
}

export const isTermDepositSymbol = (symbol: string, assetClass: string) =>
  assetClass === TERM_DEPOSIT_ASSET_CLASS && Object.values(TERM_DEPOSIT_SYMBOLS).includes(symbol);

// Interés a cobrar al vencimiento, en la moneda base del portfolio.
export function settlementInterest(
  row: TermDepositRow,
  baseCurrency: string,
  fx: FxRate | null,
): string | null {
  const maturity = row.maturity_date ?? row.start_date;
  return convert(accruedInterest(row, maturity), row.currency, baseCurrency, fx);
}

// ---------- API ----------

const fields = {
  kind: z.enum(TERM_DEPOSIT_KINDS, { message: "El tipo debe ser plazo fijo o FCI" }),
  currency: z.enum(TERM_DEPOSIT_CURRENCIES, { message: "La divisa debe ser USD o ARS" }),
  amount: decimalString({ min: "positive", label: "El monto" }),
  tna: decimalString({ min: "non-negative", label: "La TNA" }).refine((v) => compare(v, 1000) <= 0, {
    message: "La TNA no puede superar 1000 %",
  }),
  startDate: z.iso.date({ message: "La fecha de inicio debe tener formato AAAA-MM-DD" }),
  maturityDate: z.iso.date({ message: "El vencimiento debe tener formato AAAA-MM-DD" }).nullable().optional(),
  sourceName: z.string().trim().min(1, { message: "La sede es obligatoria" }).max(60),
  sourceType: z.enum(SOURCE_TYPES, { message: "El tipo de sede no es válido" }).optional(),
  notes: z.string().trim().max(200, { message: "La nota admite hasta 200 caracteres" }).nullable().optional(),
};

type Shape = {
  kind?: TermDepositKind;
  startDate?: string;
  maturityDate?: string | null;
};

// Plazo fijo con vencimiento posterior al inicio; FCI sin vencimiento.
function checkDates(value: Shape, ctx: z.RefinementCtx, today: string) {
  if (value.startDate && value.startDate > today) {
    ctx.addIssue({ code: "custom", path: ["startDate"], message: "La fecha de inicio no puede ser futura" });
  }
  if (value.kind === "plazo_fijo") {
    if (!value.maturityDate) {
      ctx.addIssue({ code: "custom", path: ["maturityDate"], message: "El plazo fijo necesita fecha de vencimiento" });
    } else if (value.startDate && value.maturityDate <= value.startDate) {
      ctx.addIssue({ code: "custom", path: ["maturityDate"], message: "El vencimiento debe ser posterior al inicio" });
    }
  }
  if (value.kind === "fci" && value.maturityDate) {
    ctx.addIssue({ code: "custom", path: ["maturityDate"], message: "Un FCI no tiene vencimiento" });
  }
}

export function createTermDepositSchema(now: Date) {
  const today = todayInArgentina(now);
  return z
    .object(fields)
    .strict()
    .superRefine((v, ctx) => checkDates(v, ctx, today));
}

const patchSchema = z.object(fields).partial().strict();

type OnError = (error: unknown) => void;

const LIST = { notFound: "El portfolio no existe", internal: "No se pudieron leer los plazos fijos y FCI" };
const CREATE = { notFound: "El portfolio no existe", internal: "No se pudo guardar el depósito" };
const UPDATE = { notFound: "El depósito no existe", internal: "No se pudo actualizar el depósito" };
const DELETE = { notFound: "El depósito no existe", internal: "No se pudo borrar el depósito" };
const idSchema = (label: string) => z.uuid({ message: `${label} debe ser un UUID` });
const notFound = (message: string) => ({ status: 404 as const, body: { error: "not_found" as const, message } });

export async function listTermDeposits(
  portfolioId: unknown,
  store: PortfolioStore,
  deposits: TermDepositStore,
  onError: OnError,
  now: Date = new Date(),
): Promise<Outcome<{ items: TermDeposit[] }>> {
  const id = idSchema("portfolioId").safeParse(portfolioId);
  if (!id.success) return invalidRequest("El pedido no es válido", id.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, LIST, onError);
    if (!portfolio.data) return notFound(LIST.notFound);
    const rows = await deposits.listTermDeposits(id.data);
    if (rows.error) return mapRpcError(rows.error, LIST, onError);
    const today = todayInArgentina(now);
    return { status: 200, body: { items: rows.data.map((r) => toTermDeposit(r, today)) } };
  } catch (error) {
    onError(error);
    return internalError(LIST.internal);
  }
}

export async function createTermDeposit(
  portfolioId: unknown,
  body: unknown,
  store: PortfolioStore,
  deposits: TermDepositStore,
  onError: OnError,
  now: Date = new Date(),
): Promise<Outcome<TermDeposit>> {
  const id = idSchema("portfolioId").safeParse(portfolioId);
  if (!id.success) return invalidRequest("El depósito no es válido", id.error);
  const parsed = createTermDepositSchema(now).safeParse(body ?? {});
  if (!parsed.success) return invalidRequest("El depósito no es válido", parsed.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, CREATE, onError);
    if (!portfolio.data) return notFound(CREATE.notFound);
    const d = parsed.data;
    const saved = await deposits.createTermDeposit({
      portfolio_id: id.data,
      kind: d.kind,
      currency: d.currency,
      amount: d.amount,
      tna: d.tna,
      start_date: d.startDate,
      maturity_date: d.kind === "plazo_fijo" ? (d.maturityDate ?? null) : null,
      source_name: d.sourceName,
      source_type: d.sourceType ?? "bank",
      notes: d.notes || null,
    });
    if (saved.error) return mapRpcError(saved.error, CREATE, onError);
    return { status: 201, body: toTermDeposit(saved.data, todayInArgentina(now)) };
  } catch (error) {
    onError(error);
    return internalError(CREATE.internal);
  }
}

export async function updateTermDeposit(
  depositId: unknown,
  body: unknown,
  deposits: TermDepositStore,
  onError: OnError,
  now: Date = new Date(),
): Promise<Outcome<TermDeposit>> {
  const id = idSchema("depositId").safeParse(depositId);
  if (!id.success) return invalidRequest("El pedido no es válido", id.error);
  const parsed = patchSchema.safeParse(body ?? {});
  if (!parsed.success) return invalidRequest("Los cambios no son válidos", parsed.error);
  try {
    const current = await deposits.getTermDeposit(id.data);
    if (current.error) return mapRpcError(current.error, UPDATE, onError);
    if (!current.data) return notFound(UPDATE.notFound);
    const cur = current.data;
    if (cur.settled_at) {
      return { status: 409, body: { error: "conflict", message: "El plazo fijo ya venció y se liquidó: no se puede editar" } };
    }

    const p = parsed.data;
    const kind = p.kind ?? cur.kind;
    const merged = {
      kind,
      startDate: p.startDate ?? cur.start_date,
      maturityDate: kind === "fci" ? null : p.maturityDate !== undefined ? p.maturityDate : cur.maturity_date,
    };
    const issues: string[] = [];
    const ctx = { addIssue: (i: { message?: string }) => issues.push(i.message ?? "") } as unknown as z.RefinementCtx;
    checkDates(merged, ctx, todayInArgentina(now));
    if (issues.length) {
      return { status: 400, body: { error: "invalid_request", message: "Los cambios no son válidos", issues } };
    }

    const patch: TermDepositPatch = {
      ...(p.kind ? { kind: p.kind } : {}),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.amount ? { amount: p.amount } : {}),
      ...(p.tna ? { tna: p.tna } : {}),
      ...(p.startDate ? { start_date: p.startDate } : {}),
      maturity_date: merged.maturityDate,
      ...(p.sourceName ? { source_name: p.sourceName } : {}),
      ...(p.sourceType ? { source_type: p.sourceType } : {}),
      ...(p.notes !== undefined ? { notes: p.notes || null } : {}),
    };
    const saved = await deposits.updateTermDeposit(id.data, patch);
    if (saved.error) return mapRpcError(saved.error, UPDATE, onError);
    if (!saved.data) return notFound(UPDATE.notFound);
    return { status: 200, body: toTermDeposit(saved.data, todayInArgentina(now)) };
  } catch (error) {
    onError(error);
    return internalError(UPDATE.internal);
  }
}

export async function deleteTermDeposit(
  depositId: unknown,
  deposits: TermDepositStore,
  onError: OnError,
): Promise<Outcome<null>> {
  const id = idSchema("depositId").safeParse(depositId);
  if (!id.success) return invalidRequest("El pedido no es válido", id.error);
  try {
    const deleted = await deposits.deleteTermDeposit(id.data);
    if (deleted.error) return mapRpcError(deleted.error, DELETE, onError);
    if (!deleted.data) return notFound(DELETE.notFound);
    return { status: 204, body: null };
  } catch (error) {
    onError(error);
    return internalError(DELETE.internal);
  }
}

// ---------- Vencimientos (CheckAlertsFunction) ----------

export interface MaturedDepositRow extends TermDepositRow {
  user_id: string;
  base_currency: string;
}

export interface PushPayloadLike {
  title: string;
  body: string;
  url: string;
}

export interface TermDepositSettleStore {
  // Plazos fijos sin liquidar con vencimiento <= `today`.
  listMaturedDeposits(today: string): Promise<MaturedDepositRow[]>;
  // Dólar MEP más reciente (pesos por dólar), si hay.
  latestFx(): Promise<FxRate | null>;
  // Marca settled_at e inserta el cobro; false si ya estaba liquidado.
  settleTermDeposit(id: string, interest: string, receivedAt: string, symbol: string): Promise<boolean>;
  listSubscriptionsForUser(userId: string): Promise<Array<{ id: string; endpoint: string; p256dh: string; auth: string }>>;
  deleteSubscriptionById(id: string): Promise<void>;
}

export interface TermDepositSender {
  send(
    sub: { endpoint: string; p256dh: string; auth: string },
    payload: PushPayloadLike,
  ): Promise<{ ok: true } | { ok: false; gone: boolean; error: unknown }>;
}

export interface SettlementSummary {
  checked: number;
  settled: number;
  skippedNoFx: number;
  sent: number;
  removedSubscriptions: number;
}

const formatAmount = (amount: string, currency: string) =>
  `${currency === "ARS" ? "$" : "US$"} ${Number(amount).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function settleMaturedDeposits(
  store: TermDepositSettleStore,
  sender: TermDepositSender,
  onError: OnError,
  now: Date = new Date(),
): Promise<SettlementSummary> {
  const summary: SettlementSummary = { checked: 0, settled: 0, skippedNoFx: 0, sent: 0, removedSubscriptions: 0 };
  const today = todayInArgentina(now);
  const matured = await store.listMaturedDeposits(today);
  summary.checked = matured.length;
  if (matured.length === 0) return summary;

  const needsFx = matured.some((d) => d.currency.toUpperCase() !== d.base_currency.toUpperCase());
  const fx = needsFx ? await store.latestFx() : null;

  for (const dep of matured) {
    const interest = settlementInterest(dep, dep.base_currency, fx);
    if (interest === null) {
      // Sin dólar MEP no se puede pasar a la moneda base: se reintenta en la próxima corrida.
      summary.skippedNoFx++;
      continue;
    }
    const receivedAt = dep.maturity_date ?? today;
    const settled = await store.settleTermDeposit(dep.id, interest, receivedAt, `PF-${dep.currency}`);
    if (!settled) continue;
    summary.settled++;

    const original = accruedInterest(dep, receivedAt);
    const payload: PushPayloadLike = {
      title: `Venció tu plazo fijo en ${dep.source_name}`,
      body: `Cobraste ${formatAmount(original, dep.currency)} de interés sobre ${formatAmount(dep.amount, dep.currency)}. Ya está en Cobros.`,
      url: "/cobros/",
    };
    try {
      for (const sub of await store.listSubscriptionsForUser(dep.user_id)) {
        const outcome = await sender.send(sub, payload);
        if (outcome.ok) summary.sent++;
        else if (outcome.gone) {
          await store.deleteSubscriptionById(sub.id);
          summary.removedSubscriptions++;
        } else onError(outcome.error);
      }
    } catch (error) {
      onError(error);
    }
  }
  return summary;
}
