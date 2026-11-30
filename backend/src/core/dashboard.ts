// Métricas del dashboard consolidado (tarea 3.3, issue #28).
//
// Junta las tenencias actuales del portfolio, el último precio cacheado de
// cada activo (price_cache, que se refresca acá mismo si venció: ver
// core/prices) y el motor de métricas determinístico. El backend calcula; el
// frontend solo muestra.
//
// Precios: de cada (símbolo, clase de activo) se usa el más reciente entre
// las fuentes, y solo si está en la moneda base del portfolio. Un precio en
// otra moneda no se convierte (no hay tipo de cambio todavía): ese lote queda
// como "sin precio", igual que si no hubiera precio.

import { z } from "zod";
import { convert, FX_ASSET, isFxRow, latestFx, otherCurrency, type FxRate } from "./fx";
import type { Asset } from "./prices";
import { summarizeIncome, totalReturn, type IncomeStore, type IncomeSummary, type TotalReturn } from "./income";
import { computePortfolioMetrics, type HoldingLot, type PortfolioMetrics } from "./metrics";
import type { PortfolioStore, StoreResult } from "./portfolios";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";
import { isTermDepositSymbol, termDepositLots, todayInArgentina, type TermDepositStore } from "./term-deposits";

export interface PriceRow {
  symbol: string;
  asset_class: string;
  source: string;
  price: string;
  currency: string;
  fetched_at: string;
  change_percent_24h?: string | null;
}

export interface PriceStore {
  // Precios cacheados de esos activos (todas las fuentes y monedas).
  pricesFor(symbols: string[]): Promise<StoreResult<PriceRow[]>>;
}

export interface PriceUsed {
  symbol: string;
  assetClass: string;
  price: string;
  source: string;
  fetchedAt: string;
}

export interface DashboardResult {
  portfolio: { id: string; name: string; baseCurrency: string };
  metrics: PortfolioMetrics;
  prices: PriceUsed[];
  // Fecha del precio más viejo usado: hasta cuándo es válido el cálculo.
  pricesAsOf: string | null;
  // Dólar MEP usado para pasar precios entre ARS y USD (tarea 5.13).
  fx: FxRate | null;
  // El patrimonio total en la otra moneda del par ARS/USD, si hay cambio.
  alternate: { currency: string; totalValue: string } | null;
  // Dividendos, staking e intereses cobrados (tarea 5.14); null si no se pidieron.
  income: IncomeSummary | null;
  // Ganancia no realizada + cobros, sobre el mismo costo base.
  totalReturn: TotalReturn | null;
}

const querySchema = z.object({
  portfolioId: z.uuid({ message: "portfolioId debe ser un UUID" }),
  concentrationThreshold: z.coerce
    .number({ message: "concentrationThreshold debe ser un número" })
    .gt(0)
    .max(100)
    .optional(),
});

const MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudieron calcular las métricas" };

export async function getDashboard(
  input: { portfolioId: unknown; concentrationThreshold?: unknown },
  store: PortfolioStore,
  prices: PriceStore,
  onError: (error: unknown) => void,
  // Trae de las APIs los precios vencidos; sin él se usa solo el cache.
  refresh?: (assets: Asset[], cached: PriceRow[]) => Promise<PriceRow[]>,
  // Cobros del portfolio (tarea 5.14); sin él el rendimiento no los incluye.
  incomeStore?: IncomeStore,
  // Plazos fijos y FCI (issue #171); sin él no suman al patrimonio.
  termDepositStore?: TermDepositStore,
  now: Date = new Date(),
): Promise<Outcome<DashboardResult>> {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success) return invalidRequest("El pedido de métricas no es válido", parsed.error);
  const { portfolioId, concentrationThreshold } = parsed.data;

  try {
    const portfolio = await store.getPortfolio(portfolioId);
    if (portfolio.error) return mapRpcError(portfolio.error, MESSAGES, onError);
    if (!portfolio.data) return { status: 404, body: { error: "not_found", message: MESSAGES.notFound } };
    const currency = portfolio.data.base_currency;

    const holdings = await store.listHoldings(portfolioId, false);
    if (holdings.error) return mapRpcError(holdings.error, MESSAGES, onError);

    // Plazos fijos y FCI: si fallan se muestra igual el dashboard sin ellos.
    let deposits: Awaited<ReturnType<TermDepositStore["listTermDeposits"]>>["data"] = [];
    if (termDepositStore) {
      const rows = await termDepositStore.listTermDeposits(portfolioId);
      if (rows.error) onError(rows.error);
      else deposits = rows.data ?? [];
    }

    // Con moneda base ARS o USD también se pide el dólar MEP para convertir.
    const wantsFx = otherCurrency(currency) !== null && (holdings.data.length > 0 || deposits.length > 0);
    // El efectivo (USD o ARS en clase forex, 11cashfromsales) no se cotiza.
    const priced = holdings.data.filter((h) => !isCash(h.symbol, h.asset_class));
    const symbols = [...new Set([...priced.map((h) => h.symbol), ...(wantsFx ? [FX_ASSET.symbol] : [])])];
    const cached = symbols.length ? await prices.pricesFor(symbols) : { data: [], error: null };
    if (cached.error) return mapRpcError(cached.error, MESSAGES, onError);

    const assets = [
      ...priced.map((h) => ({ symbol: h.symbol, assetClass: h.asset_class })),
      ...(wantsFx ? [FX_ASSET] : []),
    ];
    const rows = refresh && assets.length ? await refresh(assets, cached.data) : cached.data;
    const fx = wantsFx ? latestFx(rows) : null;
    const latest = latestPrices(rows, currency, fx);

    const depositLots = termDepositLots(deposits, currency, fx, todayInArgentina(now)).lots;
    const lots: HoldingLot[] = holdings.data.map((h) => ({
      id: h.id,
      symbol: h.symbol,
      assetClass: h.asset_class,
      quantity: h.quantity,
      costBasis: h.cost_basis,
      fee: h.fee,
      sourceName: h.source_name,
      sourceType: h.source_type,
    }));
    lots.push(...depositLots);
    const metrics = computePortfolioMetrics(
      lots,
      // Los depósitos ya vienen valuados (cantidad = valor, precio 1) y el
      // efectivo vale 1 en su moneda.
      (symbol, assetClass) =>
        isTermDepositSymbol(symbol, assetClass)
          ? "1"
          : isCash(symbol, assetClass)
            ? (convert("1", symbol, currency, fx) ?? undefined)
            : latest.get(priceKey(symbol, assetClass))?.price,
      concentrationThreshold ? { concentrationThresholdPercent: concentrationThreshold } : {},
    );

    // Solo los precios que efectivamente valuaron alguna tenencia.
    const used = [...latest.values()]
      .filter((p) => lots.some((lot) => priceKey(lot.symbol, lot.assetClass) === priceKey(p.symbol, p.asset_class)))
      .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.asset_class.localeCompare(b.asset_class));

    let income: IncomeSummary | null = null;
    if (incomeStore) {
      // Si fallan los cobros se muestra igual el dashboard, sin rendimiento total.
      const rows = await incomeStore.listIncome(portfolioId);
      if (rows.error) onError(rows.error);
      else income = summarizeIncome(rows.data);
    }
    const gain = metrics.unrealizedGain;

    return {
      status: 200,
      body: {
        portfolio: { id: portfolio.data.id, name: portfolio.data.name, baseCurrency: currency },
        metrics,
        prices: used.map((p) => ({
          symbol: p.symbol,
          assetClass: p.asset_class,
          price: p.price,
          source: p.source,
          fetchedAt: p.fetched_at,
          ...(p.original ? { convertedFrom: p.original } : {}),
        })),
        pricesAsOf: used.reduce<string | null>(
          (oldest, p) => (oldest === null || Date.parse(p.fetched_at) < Date.parse(oldest) ? p.fetched_at : oldest),
          null,
        ),
        fx,
        alternate: alternateTotal(metrics.totalValue, currency, fx),
        income,
        totalReturn: income ? totalReturn(gain.value, gain.costBasis, income.total) : null,
      },
    };
  } catch (error) {
    onError(error);
    return internalError(MESSAGES.internal);
  }
}

// Efectivo: un lote de USD o ARS en clase forex vale 1 en su moneda.
export const isCash = (symbol: string, assetClass: string) =>
  assetClass === "forex" && ["USD", "ARS"].includes(symbol.toUpperCase());

function priceKey(symbol: string, assetClass: string): string {
  return `${assetClass}:${symbol.toUpperCase()}`;
}

type ConvertedRow = PriceRow & { original?: { price: string; currency: string } };

// El precio más reciente de cada activo entre las fuentes, en la moneda base.
// Un precio en ARS o USD se convierte con el dólar MEP si la base es la otra.
function latestPrices(rows: PriceRow[], currency: string, fx: FxRate | null): Map<string, ConvertedRow> {
  const latest = new Map<string, ConvertedRow>();
  for (const source of rows) {
    if (isFxRow(source)) continue;
    let row: ConvertedRow = source;
    if (source.currency.toUpperCase() !== currency.toUpperCase()) {
      const price = convert(source.price, source.currency, currency, fx);
      if (price === null) continue;
      row = { ...source, price, currency: currency.toUpperCase(), original: { price: source.price, currency: source.currency } };
    }
    const key = priceKey(row.symbol, row.asset_class);
    const current = latest.get(key);
    // Ante la misma fecha gana el precio en la moneda base (sin convertir).
    const newer = !current || Date.parse(row.fetched_at) > Date.parse(current.fetched_at);
    const sameTimeNative = current && Date.parse(row.fetched_at) === Date.parse(current.fetched_at) && current.original && !row.original;
    if (newer || sameTimeNative) latest.set(key, row);
  }
  return latest;
}

function alternateTotal(total: string, currency: string, fx: FxRate | null) {
  const other = otherCurrency(currency);
  const value = other ? convert(total, currency, other, fx) : null;
  return other && value !== null ? { currency: other, totalValue: value } : null;
}
