// Fotos del patrimonio (tarea 5.3, issue #84). Una foto guarda en `snapshots`
// el valor total, el costo y la composición del portfolio en ese momento, con
// las mismas métricas que el dashboard; la serie de fotos arma el gráfico de
// evolución. Las fotos no se editan: se agregan y se leen.

import type { TermDepositStore } from "./term-deposits";
import { z } from "zod";
import { getDashboard, type PriceRow, type PriceStore } from "./dashboard";
import type { Asset } from "./prices";
import type { PortfolioStore, StoreResult } from "./portfolios";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";

export interface SnapshotRow {
  id: string;
  portfolio_id: string;
  label: string | null;
  total_value: string;
  total_cost_basis: string;
  by_asset_class: Array<{ assetClass: string; value: string }>;
  holdings: Array<{ symbol: string; assetClass: string; quantity: string; value: string | null }>;
  created_at: string;
}

export type NewSnapshot = Omit<SnapshotRow, "id" | "created_at">;

export interface SnapshotStore {
  createSnapshot(input: NewSnapshot): Promise<StoreResult<SnapshotRow>>;
  // De la más vieja a la más nueva.
  listSnapshots(portfolioId: string): Promise<StoreResult<SnapshotRow[]>>;
}

export interface Snapshot {
  id: string;
  portfolioId: string;
  label: string | null;
  totalValue: string;
  totalCostBasis: string;
  byAssetClass: SnapshotRow["by_asset_class"];
  holdings: SnapshotRow["holdings"];
  createdAt: string;
}

const idSchema = z.uuid({ message: "portfolioId debe ser un UUID" });
const bodySchema = z
  .object({ label: z.string().trim().max(80, { message: "La etiqueta admite hasta 80 caracteres" }).optional() })
  .strict();

const MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudo guardar la foto del patrimonio" };
const LIST_MESSAGES = { notFound: "El portfolio no existe", internal: "No se pudieron leer las fotos del patrimonio" };

export function toSnapshot(row: SnapshotRow): Snapshot {
  return {
    id: row.id,
    portfolioId: row.portfolio_id,
    label: row.label,
    totalValue: row.total_value,
    totalCostBasis: row.total_cost_basis,
    byAssetClass: row.by_asset_class,
    holdings: row.holdings,
    createdAt: row.created_at,
  };
}

export async function createSnapshot(
  portfolioId: unknown,
  body: unknown,
  store: PortfolioStore,
  snapshots: SnapshotStore,
  prices: PriceStore,
  onError: (error: unknown) => void,
  refresh?: (assets: Asset[], cached: PriceRow[]) => Promise<PriceRow[]>,
  // Plazos fijos y FCI (issue #171), para que la foto coincida con el dashboard.
  termDeposits?: TermDepositStore,
): Promise<Outcome<Snapshot>> {
  const parsed = bodySchema.safeParse(body ?? {});
  if (!parsed.success) return invalidRequest("La foto del patrimonio no es válida", parsed.error);

  // Mismo cálculo que el dashboard: la foto coincide con lo que se ve.
  const dashboard = await getDashboard({ portfolioId }, store, prices, onError, refresh, undefined, termDeposits);
  if (dashboard.status !== 200) return dashboard as Outcome<never>;
  const { metrics } = dashboard.body;

  try {
    const saved = await snapshots.createSnapshot({
      portfolio_id: dashboard.body.portfolio.id,
      label: parsed.data.label || null,
      total_value: metrics.totalValue,
      total_cost_basis: metrics.unrealizedGain.costBasis,
      by_asset_class: metrics.byAssetClass.map((c) => ({ assetClass: c.assetClass, value: c.value })),
      holdings: metrics.positions.map((p) => ({
        symbol: p.symbol,
        assetClass: p.assetClass,
        quantity: p.quantity,
        value: p.value,
      })),
    });
    if (saved.error) return mapRpcError(saved.error, MESSAGES, onError);
    return { status: 201, body: toSnapshot(saved.data) };
  } catch (error) {
    onError(error);
    return internalError(MESSAGES.internal);
  }
}

export async function listSnapshots(
  portfolioId: unknown,
  store: PortfolioStore,
  snapshots: SnapshotStore,
  onError: (error: unknown) => void,
): Promise<Outcome<Snapshot[]>> {
  const id = idSchema.safeParse(portfolioId);
  if (!id.success) return invalidRequest("El pedido de fotos no es válido", id.error);
  try {
    const portfolio = await store.getPortfolio(id.data);
    if (portfolio.error) return mapRpcError(portfolio.error, LIST_MESSAGES, onError);
    if (!portfolio.data) return { status: 404, body: { error: "not_found", message: LIST_MESSAGES.notFound } };
    const rows = await snapshots.listSnapshots(id.data);
    if (rows.error) return mapRpcError(rows.error, LIST_MESSAGES, onError);
    return { status: 200, body: rows.data.map(toSnapshot) };
  } catch (error) {
    onError(error);
    return internalError(LIST_MESSAGES.internal);
  }
}
