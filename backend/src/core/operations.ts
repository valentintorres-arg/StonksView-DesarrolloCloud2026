// Historial de operaciones (tarea 5.5, issue #86): compras, transferencias y
// ventas de un portfolio en una sola lista, de la más nueva a la más vieja.
//
// Ventas y transferencias salen de sus tablas (`sales`, `transfers`), que
// guardan todo el detalle. Las compras no se registran aparte: cada lote es
// una compra. Su cantidad original se reconstruye con lo que el lote tiene
// hoy, más lo que se vendió y se transfirió desde él, menos lo que recibió de
// otras sedes. Un lote que nació de una transferencia da 0 y no es compra.

import { z } from "zod";
import { add, compare, sub, sum, toString } from "./decimal";
import type { HoldingRow, PortfolioStore, StoreResult } from "./portfolios";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";

export interface TransferRow {
  id: string;
  symbol: string;
  quantity: string;
  from_holding_id: string | null;
  to_holding_id: string | null;
  from_source_name: string;
  to_source_name: string;
  created_at: string;
}

export interface SaleRow {
  id: string;
  symbol: string;
  quantity: string;
  sale_price: string;
  proceeds: string;
  cost_basis: string;
  realized_gain: string;
  method: "fifo" | "lifo";
  lots_consumed: Array<{
    holding_id: string;
    source_name: string;
    acquired_at: string | null;
    quantity: string;
    unit_cost: string;
    fee: string;
    cost: string;
  }>;
  sold_at: string;
}

export interface OperationsStore {
  listTransfers(portfolioId: string): Promise<StoreResult<TransferRow[]>>;
  listSales(portfolioId: string): Promise<StoreResult<SaleRow[]>>;
}

interface Base {
  id: string;
  occurredAt: string;
  symbol: string;
  assetClass: string | null;
  quantity: string;
}

export type Operation =
  | (Base & {
      kind: "purchase";
      holdingId: string;
      sourceName: string;
      sourceType: string;
      unitCost: string | null;
      remaining: string;
    })
  | (Base & { kind: "transfer"; fromSourceName: string; toSourceName: string })
  | (Base & {
      kind: "sale";
      salePrice: string;
      proceeds: string;
      costBasis: string;
      realizedGain: string;
      method: "fifo" | "lifo";
      lots: Array<{ holdingId: string; sourceName: string; acquiredAt: string | null; quantity: string; unitCost: string; cost: string }>;
    });

const idSchema = z.uuid({ message: "portfolioId debe ser un UUID" });
const MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudo leer el historial de operaciones" };

export async function listOperations(
  portfolioId: unknown,
  store: PortfolioStore,
  operations: OperationsStore,
  onError: (error: unknown) => void,
): Promise<Outcome<Operation[]>> {
  const id = idSchema.safeParse(portfolioId);
  if (!id.success) return invalidRequest("El pedido de historial no es válido", id.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, MESSAGES, onError);
    if (!portfolio.data) return { status: 404, body: { error: "not_found", message: MESSAGES.notFound } };

    const [holdings, transfers, sales] = await Promise.all([
      store.listHoldings(id.data, true),
      operations.listTransfers(id.data),
      operations.listSales(id.data),
    ]);
    for (const r of [holdings, transfers, sales]) if (r.error) return mapRpcError(r.error, MESSAGES, onError);
    return { status: 200, body: buildOperations(holdings.data!, transfers.data!, sales.data!) };
  } catch (error) {
    onError(error);
    return internalError(MESSAGES.internal);
  }
}

export function buildOperations(holdings: HoldingRow[], transfers: TransferRow[], sales: SaleRow[]): Operation[] {
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const classOf = (holdingId: string | null | undefined) => (holdingId ? (byId.get(holdingId)?.asset_class ?? null) : null);

  // Movimientos de cada lote para reconstruir la cantidad comprada.
  const out = new Map<string, string[]>();
  const into = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, key: string, value: string) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const t of transfers) {
    if (t.from_holding_id === t.to_holding_id) continue; // lote movido entero: no cambia su cantidad
    if (t.from_holding_id) push(out, t.from_holding_id, t.quantity);
    if (t.to_holding_id) push(into, t.to_holding_id, t.quantity);
  }
  for (const s of sales) for (const lot of s.lots_consumed) push(out, lot.holding_id, lot.quantity);

  const purchases: Operation[] = [];
  for (const h of holdings) {
    const original = sub(add(h.quantity, sum(out.get(h.id) ?? [])), sum(into.get(h.id) ?? []));
    if (compare(original, "0") <= 0) continue;
    purchases.push({
      kind: "purchase",
      id: h.id,
      occurredAt: h.acquired_at ?? h.created_at,
      symbol: h.symbol,
      assetClass: h.asset_class,
      quantity: toString(original),
      holdingId: h.id,
      sourceName: h.source_name,
      sourceType: h.source_type,
      unitCost: h.cost_basis,
      remaining: h.quantity,
    });
  }

  const moves: Operation[] = transfers.map((t) => ({
    kind: "transfer",
    id: t.id,
    occurredAt: t.created_at,
    symbol: t.symbol,
    assetClass: classOf(t.from_holding_id) ?? classOf(t.to_holding_id),
    quantity: t.quantity,
    fromSourceName: t.from_source_name,
    toSourceName: t.to_source_name,
  }));

  const sold: Operation[] = sales.map((s) => ({
    kind: "sale",
    id: s.id,
    occurredAt: s.sold_at,
    symbol: s.symbol,
    assetClass: classOf(s.lots_consumed[0]?.holding_id),
    quantity: s.quantity,
    salePrice: s.sale_price,
    proceeds: s.proceeds,
    costBasis: s.cost_basis,
    realizedGain: s.realized_gain,
    method: s.method,
    lots: s.lots_consumed.map((l) => ({
      holdingId: l.holding_id,
      sourceName: l.source_name,
      acquiredAt: l.acquired_at,
      quantity: l.quantity,
      unitCost: l.unit_cost,
      cost: l.cost,
    })),
  }));

  return [...purchases, ...moves, ...sold].sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || a.kind.localeCompare(b.kind),
  );
}
