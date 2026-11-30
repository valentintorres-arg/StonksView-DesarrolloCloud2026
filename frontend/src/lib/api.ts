// Cliente de la API del backend. Manda el JWT de la sesión de Supabase en
// cada request: la API lo usa para que RLS se aplique como el usuario.
// Los montos llegan como string decimal exacto; se formatean solo al mostrar.

import { DemoReadOnlyError, demoResponse, isDemo } from "./demo";
import type { LlmSettingsView, SaveLlmSettings } from "./llm-settings";
import { getSupabase } from "./supabase";

export interface Portfolio {
  id: string;
  name: string;
  baseCurrency: string;
  createdAt: string;
}

// Un lote: una compra concreta en una sede. `costBasis` es POR UNIDAD.
export interface Holding {
  id: string;
  portfolioId: string;
  symbol: string;
  assetClass: string;
  quantity: string;
  costBasis: string | null;
  fee: string | null;
  sourceType: string;
  sourceName: string;
  acquiredAt: string | null;
  lockupExpiry: string | null;
  ratio: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

// Lo que se manda al crear un lote (POST /portfolios/{id}/holdings). Los
// números van como string decimal para no perder precisión.
export interface NewHolding {
  symbol: string;
  assetClass: string;
  quantity: string;
  costBasis: string | null;
  fee: string | null;
  sourceType: string;
  sourceName: string;
  acquiredAt: string | null;
  lockupExpiry: string | null;
  ratio: string | null;
  notes: string | null;
}

export interface Breakdown {
  value: string;
  sharePercent: string | null;
}

export interface SourceBreakdown extends Breakdown {
  sourceName: string;
  sourceType: string;
  lots: number;
}

export interface SourceTypeBreakdown extends Breakdown {
  sourceType: string;
  sources: number;
  lots: number;
}

export interface CustodyExposure extends Breakdown {
  sources: number;
}

export interface CustodySummary {
  selfCustody: CustodyExposure;
  thirdParty: CustodyExposure;
}

export interface AssetClassBreakdown extends Breakdown {
  assetClass: string;
  lots: number;
}

export interface SymbolBreakdown extends Breakdown {
  symbol: string;
  assetClass: string;
}

export interface LotValuation {
  id: string;
  sourceName: string;
  quantity: string;
  costBasis: string | null;
  value: string | null;
  unrealizedGain: string | null;
}

// Todos los lotes de un símbolo y clase, valuados por el backend.
export interface Position {
  symbol: string;
  assetClass: string;
  quantity: string;
  price: string | null;
  value: string | null;
  sharePercent: string | null;
  averageCost: string | null;
  unrealizedGain: string | null;
  unrealizedGainPercent: string | null;
  sources: number;
  lots: LotValuation[];
}

// Campos de un lote que se pueden cambiar (PATCH /holdings/{id}).
export type HoldingPatch = Partial<Pick<NewHolding, "costBasis" | "fee" | "acquiredAt" | "lockupExpiry" | "ratio" | "notes">>;

export interface Dashboard {
  portfolio: { id: string; name: string; baseCurrency: string };
  metrics: {
    totalValue: string;
    valuedLots: number;
    unpricedHoldings: Array<{ id: string; symbol: string; assetClass: string }>;
    bySource: SourceBreakdown[];
    bySourceType: SourceTypeBreakdown[];
    custody: CustodySummary;
    byAssetClass: AssetClassBreakdown[];
    bySymbol: SymbolBreakdown[];
    unrealizedGain: {
      value: string;
      costBasis: string;
      marketValue: string;
      percent: string | null;
      lotsWithoutCostBasis: number;
    };
    concentration: {
      thresholdPercent: number;
      largestSource: SourceBreakdown | null;
      largestSymbol: SymbolBreakdown | null;
      sourcesOverThreshold: SourceBreakdown[];
      symbolsOverThreshold: SymbolBreakdown[];
    };
    positions: Position[];
  };
  prices: Array<{ symbol: string; assetClass: string; price: string; source: string; fetchedAt: string }>;
  pricesAsOf: string | null;
  // Dólar MEP con el que se pasan precios entre ARS y USD (tarea 5.13).
  fx: { rate: string; source: string; fetchedAt: string } | null;
  // Patrimonio total en la otra moneda del par ARS/USD.
  alternate: { currency: string; totalValue: string } | null;
  // Dividendos, staking e intereses cobrados (tarea 5.14).
  income?: IncomeSummary | null;
  // Ganancia no realizada + cobros.
  totalReturn?: { value: string; percent: string | null } | null;
}

export type IncomeKind = "dividend" | "staking" | "interest";

// Cobro: dividendo, staking o interés, en la moneda base del portfolio.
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

// Plazos fijos y FCI (issue #171). Valor e interés vienen calculados al día.
export type TermDepositKind = "plazo_fijo" | "fci";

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
  accruedDays: number;
  interest: string;
  value: string;
  matured: boolean;
}

export interface NewTermDeposit {
  kind: TermDepositKind;
  currency: string;
  amount: string;
  tna: string;
  startDate: string;
  maturityDate?: string | null;
  sourceName: string;
  sourceType?: string;
  notes?: string | null;
}

export interface NewIncome {
  symbol: string;
  assetClass: string;
  kind: IncomeKind;
  amount: string;
  receivedAt: string;
  notes?: string | null;
}

// Transferencia interna entre sedes propias (POST /transfers, tarea 1.8).
export interface TransferRequest {
  fromHoldingId: string;
  quantity: string;
  toSourceName: string;
  toSourceType?: string;
}

export interface TransferResult {
  transferId: string;
  fromHoldingId: string;
  toHoldingId: string;
  quantity: string;
  // Se sumó a un lote idéntico que ya existía en la sede destino.
  merged: boolean;
  // Se movió el lote entero (mismo id, otra sede).
  relocated: boolean;
}

// Venta con costo base FIFO/LIFO (POST /sales, tarea 1.8). Montos como
// string decimal exacto.
export interface SaleRequest {
  portfolioId: string;
  symbol: string;
  assetClass: string;
  quantity: string;
  salePrice: string;
  method: "fifo" | "lifo";
  soldAt?: string;
  sourceName?: string;
}

export interface SaleResult {
  saleId: string;
  quantity: string;
  salePrice: string;
  proceeds: string;
  costBasis: string;
  realizedGain: string;
  // Lo que quedó como efectivo en la sede de cada lote (11cashfromsales).
  cashCredited?: string;
  method: "fifo" | "lifo";
  lotsConsumed: Array<{
    holdingId: string;
    sourceName: string;
    acquiredAt: string | null;
    quantity: string;
    unitCost: string;
    fee: string;
    cost: string;
  }>;
}

// Foto del patrimonio (tarea 5.3): valor, costo y composición en un momento.
export interface Snapshot {
  id: string;
  portfolioId: string;
  label: string | null;
  totalValue: string;
  totalCostBasis: string;
  byAssetClass: Array<{ assetClass: string; value: string }>;
  holdings: Array<{ symbol: string; assetClass: string; quantity: string; value: string | null }>;
  createdAt: string;
}

// Operación del historial (tarea 5.5): compra (un lote), transferencia o venta.
interface OperationBase {
  id: string;
  occurredAt: string;
  symbol: string;
  assetClass: string | null;
  quantity: string;
}

export type Operation =
  | (OperationBase & {
      kind: "purchase";
      holdingId: string;
      sourceName: string;
      sourceType: string;
      unitCost: string | null;
      remaining: string;
    })
  | (OperationBase & { kind: "transfer"; fromSourceName: string; toSourceName: string })
  | (OperationBase & {
      kind: "sale";
      salePrice: string;
      proceeds: string;
      costBasis: string;
      realizedGain: string;
      method: "fifo" | "lifo";
      lots: Array<{ holdingId: string; sourceName: string; acquiredAt: string | null; quantity: string; unitCost: string; cost: string }>;
    });

// Turno del chat con IA (tarea 5.18).
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

// Acción que propone el chat (tarea 5.41). Se ejecuta solo si el usuario
// confirma, con las mismas rutas que los formularios.
export type ChatAction =
  | { type: "alert"; payload: NewPriceAlert }
  | { type: "sale"; payload: Omit<SaleRequest, "portfolioId"> }
  | { type: "transfer"; payload: TransferRequest[] }
  | { type: "holding"; payload: NewHolding }
  | { type: "snapshot"; payload: { label?: string } }
  | { type: "income"; payload: NewIncome };

export interface ChatReply {
  state: "ok" | "no_disponible" | "no_verificado" | "accion";
  answer: string;
  action?: ChatAction;
}

// Insight con IA (tarea 4.2). `text` es null cuando no está disponible.
export interface Insight {
  id: string | null;
  portfolioId: string;
  state: "ok" | "no_disponible";
  text: string | null;
  createdAt: string;
}

export interface PriceAlert {
  id: string;
  portfolioId: string;
  symbol: string;
  assetClass: string;
  sourceName: string | null;
  condition: "above" | "below";
  targetPrice: string;
  active: boolean;
  triggeredAt: string | null;
  createdAt: string;
}

export interface NewPriceAlert {
  symbol: string;
  assetClass: string;
  condition: "above" | "below";
  targetPrice: string;
  sourceName?: string | null;
}

export interface PriceAlertPatch {
  active?: boolean;
  condition?: "above" | "below";
  targetPrice?: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface CsvLineError {
  line: number;
  field?: string;
  message: string;
}

export interface CsvImportResult {
  imported: number;
  holdings: Holding[];
  format?: "stonksview" | "binance" | "broker_ar";
  skipped?: Array<{ line: number; reason: string }>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    // Detalle de validación de la API (400), por campo.
    readonly issues: string[] = [],
    // Detalle por línea para importación CSV (400).
    readonly errors: CsvLineError[] = [],
    // Código de error de la API (por ejemplo "llm_key_missing").
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

// El insight o el chat necesitan que el usuario cargue (o vuelva a cargar) su
// clave de IA en Mi cuenta.
export function needsLlmKey(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "llm_key_missing" || error.code === "llm_key_unreadable");
}

export interface MarketQuote {
  symbol: string;
  assetClass: string;
  price: string | null;
  currency: string | null;
  changePercent24h: string | null;
  source: string | null;
  fetchedAt: string | null;
  inPortfolio: boolean;
  stale: boolean;
}

// Noticia de un activo (tarea 5.30).
export interface NewsItem {
  title: string;
  publisher: string;
  url: string;
  publishedAt: string | null;
}

// Historial de precio de un activo (tarea 5.12).
export interface PriceHistory {
  symbol: string;
  assetClass: string;
  days: 7 | 30 | 365;
  currency: string | null;
  points: Array<{ t: string; price: string }>;
  fetchedAt: string | null;
  stale: boolean;
}

export interface MarketResponse {
  items: MarketQuote[];
  updatedAt: string;
}

function baseUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL;
  if (!url) throw new Error("Falta NEXT_PUBLIC_API_URL en frontend/.env.local");
  return url.replace(/\/+$/, "");
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Modo demo (issue #102): datos de ejemplo y sin escrituras.
  if (isDemo()) {
    if ((init.method ?? "GET") !== "GET") throw new ApiError(403, new DemoReadOnlyError().message);
    const demo = demoResponse(path);
    if (demo === null) throw new ApiError(404, "No disponible en el modo demo.");
    return structuredClone(demo) as T;
  }
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ApiError(401, "La sesión venció. Volvé a iniciar sesión.");

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, "No se pudo conectar con la API.");
  }

  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.message ?? "La API respondió con un error.",
      Array.isArray(body?.issues) ? body.issues : [],
      Array.isArray(body?.errors) ? body.errors : [],
      typeof body?.error === "string" ? body.error : null,
    );
  }
  return body as T;
}

export const api = {
  listPortfolios: () => request<Portfolio[]>("/portfolios"),
  createPortfolio: (name: string, baseCurrency = "USD") =>
    request<Portfolio>("/portfolios", { method: "POST", body: JSON.stringify({ name, baseCurrency }) }),
  deleteAccount: () => request<void>("/me", { method: "DELETE", body: JSON.stringify({ confirm: "BORRAR" }) }),
  renamePortfolio: (portfolioId: string, name: string) =>
    request<Portfolio>(`/portfolios/${encodeURIComponent(portfolioId)}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  deletePortfolio: (portfolioId: string) =>
    request<void>(`/portfolios/${encodeURIComponent(portfolioId)}`, { method: "DELETE" }),
  listHoldings: (portfolioId: string) => request<Holding[]>(`/portfolios/${encodeURIComponent(portfolioId)}/holdings`),
  createHolding: (portfolioId: string, holding: NewHolding) =>
    request<Holding>(`/portfolios/${encodeURIComponent(portfolioId)}/holdings`, {
      method: "POST",
      body: JSON.stringify(holding),
    }),
  updateHolding: (holdingId: string, patch: HoldingPatch) =>
    request<Holding>(`/holdings/${encodeURIComponent(holdingId)}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteHolding: (holdingId: string) =>
    request<void>(`/holdings/${encodeURIComponent(holdingId)}`, { method: "DELETE" }),
  createTransfer: (transfer: TransferRequest) =>
    request<TransferResult>("/transfers", { method: "POST", body: JSON.stringify(transfer) }),
  createSale: (sale: SaleRequest) => request<SaleResult>("/sales", { method: "POST", body: JSON.stringify(sale) }),
  dashboard: (portfolioId: string) => request<Dashboard>(`/portfolios/${encodeURIComponent(portfolioId)}/metrics`),
  listOperations: (portfolioId: string) =>
    request<Operation[]>(`/portfolios/${encodeURIComponent(portfolioId)}/operations`),
  listSnapshots: (portfolioId: string) =>
    request<Snapshot[]>(`/portfolios/${encodeURIComponent(portfolioId)}/snapshots`),
  createSnapshot: (portfolioId: string, label?: string) =>
    request<Snapshot>(`/portfolios/${encodeURIComponent(portfolioId)}/snapshots`, {
      method: "POST",
      body: JSON.stringify(label ? { label } : {}),
    }),
  askPortfolio: (portfolioId: string, question: string, history: ChatTurn[]) =>
    request<ChatReply>(
      `/portfolios/${encodeURIComponent(portfolioId)}/chat`,
      { method: "POST", body: JSON.stringify({ question, history }) },
    ),
  listIncome: (portfolioId: string) =>
    request<{ items: Income[]; summary: IncomeSummary }>(`/portfolios/${encodeURIComponent(portfolioId)}/income`),
  createIncome: (portfolioId: string, income: NewIncome) =>
    request<Income>(`/portfolios/${encodeURIComponent(portfolioId)}/income`, {
      method: "POST",
      body: JSON.stringify(income),
    }),
  deleteIncome: (incomeId: string) => request<void>(`/income/${encodeURIComponent(incomeId)}`, { method: "DELETE" }),
  listTermDeposits: (portfolioId: string) =>
    request<{ items: TermDeposit[] }>(`/portfolios/${encodeURIComponent(portfolioId)}/term-deposits`),
  createTermDeposit: (portfolioId: string, deposit: NewTermDeposit) =>
    request<TermDeposit>(`/portfolios/${encodeURIComponent(portfolioId)}/term-deposits`, {
      method: "POST",
      body: JSON.stringify(deposit),
    }),
  updateTermDeposit: (depositId: string, patch: Partial<NewTermDeposit>) =>
    request<TermDeposit>(`/term-deposits/${encodeURIComponent(depositId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteTermDeposit: (depositId: string) =>
    request<void>(`/term-deposits/${encodeURIComponent(depositId)}`, { method: "DELETE" }),
  listInsights: (portfolioId: string) => request<Insight[]>(`/portfolios/${encodeURIComponent(portfolioId)}/insights`),
  latestInsight: (portfolioId: string) =>
    request<Insight | null>(`/portfolios/${encodeURIComponent(portfolioId)}/insights/latest`),
  generateInsight: (portfolioId: string) =>
    request<Insight>(`/portfolios/${encodeURIComponent(portfolioId)}/insights`, { method: "POST", body: "{}" }),
  // Clave de IA del usuario (Mi cuenta). La API nunca devuelve la clave.
  getLlmSettings: () => request<LlmSettingsView>("/me/llm"),
  saveLlmSettings: (settings: SaveLlmSettings) =>
    request<LlmSettingsView>("/me/llm", { method: "POST", body: JSON.stringify(settings) }),
  deleteLlmSettings: () => request<LlmSettingsView>("/me/llm", { method: "DELETE" }),
  listAlerts: (portfolioId: string) =>
    request<PriceAlert[]>(`/portfolios/${encodeURIComponent(portfolioId)}/alerts`),
  createAlert: (portfolioId: string, alert: NewPriceAlert) =>
    request<PriceAlert>(`/portfolios/${encodeURIComponent(portfolioId)}/alerts`, {
      method: "POST",
      body: JSON.stringify(alert),
    }),
  updateAlert: (alertId: string, patch: PriceAlertPatch) =>
    request<PriceAlert>(`/alerts/${encodeURIComponent(alertId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteAlert: (alertId: string) =>
    request<void>(`/alerts/${encodeURIComponent(alertId)}`, { method: "DELETE" }),
  registerPushSubscription: (sub: PushSubscriptionInput) =>
    request<{ id: string; endpoint: string; createdAt: string }>("/push-subscriptions", {
      method: "POST",
      body: JSON.stringify(sub),
    }),
  unregisterPushSubscription: (endpoint: string) =>
    request<void>("/push-subscriptions", {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    }),
  importHoldingsCsv: (portfolioId: string, csv: string, options: { sourceName?: string; assetClass?: string } = {}) =>
    request<CsvImportResult>(`/portfolios/${encodeURIComponent(portfolioId)}/holdings/import`, {
      method: "POST",
      body: JSON.stringify({ csv, ...options }),
    }),
  news: (symbol: string, assetClass: string) =>
    request<{ symbol: string; assetClass: string; items: NewsItem[] }>(
      `/market/news?${new URLSearchParams({ symbol, assetClass }).toString()}`,
    ),
  priceHistory: (symbol: string, assetClass: string, days: number) =>
    request<PriceHistory>(
      `/market/history?${new URLSearchParams({ symbol, assetClass, days: String(days) }).toString()}`,
    ),
  market: (query?: {
    symbol?: string;
    assetClass?: string;
    extra?: Array<{ symbol: string; assetClass: string }>;
  }) => {
    const params = new URLSearchParams();
    if (query?.symbol) params.set("symbol", query.symbol);
    if (query?.assetClass) params.set("assetClass", query.assetClass);
    if (query?.extra?.length) {
      params.set("extra", query.extra.map((a) => `${a.assetClass}:${a.symbol}`).join(","));
    }
    const qs = params.toString();
    return request<MarketResponse>(qs ? `/market?${qs}` : "/market");
  },
};
