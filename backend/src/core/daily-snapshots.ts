// Fotos diarias automáticas del patrimonio (tarea 5.11, issue #92). La Lambda
// programada DailySnapshots recorre todos los portfolios con la service_role
// y guarda una foto por día de cada uno que tenga tenencias, con el mismo
// cálculo que el botón "Guardar foto de hoy" (createSnapshot). Si el
// portfolio ya tiene la foto automática del día, no se repite.

import type { PriceRow, PriceStore } from "./dashboard";
import { startOfArgentinaDay } from "./insights";
import type { PortfolioStore, StoreResult } from "./portfolios";
import type { Asset } from "./prices";
import { createSnapshot, type SnapshotStore } from "./snapshots";
import type { TermDepositStore } from "./term-deposits";

export const AUTOMATIC_LABEL = "Automática";

export interface DailySnapshotStore extends SnapshotStore {
  // Si el portfolio ya tiene una foto con esa etiqueta desde `since`.
  hasLabelSince(portfolioId: string, label: string, since: string): Promise<StoreResult<boolean>>;
}

export interface DailySnapshotDeps {
  // Con la service_role: lista los portfolios de todos los usuarios.
  portfolios: PortfolioStore;
  snapshots: DailySnapshotStore;
  prices: PriceStore;
  refresh?: (assets: Asset[], cached: PriceRow[]) => Promise<PriceRow[]>;
  termDeposits?: TermDepositStore;
  now?: () => Date;
  onError: (error: unknown) => void;
}

export interface DailySnapshotSummary {
  portfolios: number;
  created: number;
  // Ya tenían la foto del día.
  alreadyTaken: number;
  // Sin tenencias: una foto en cero no aporta.
  empty: number;
  failed: number;
}

export async function takeDailySnapshots(deps: DailySnapshotDeps): Promise<DailySnapshotSummary> {
  const since = startOfArgentinaDay((deps.now ?? (() => new Date()))()).toISOString();
  const summary: DailySnapshotSummary = { portfolios: 0, created: 0, alreadyTaken: 0, empty: 0, failed: 0 };

  const portfolios = await deps.portfolios.listPortfolios();
  if (portfolios.error) {
    deps.onError(portfolios.error);
    return summary;
  }
  summary.portfolios = portfolios.data.length;

  // Uno por vez: son pocos y así no se pisan los refrescos de precios.
  for (const portfolio of portfolios.data) {
    try {
      const taken = await deps.snapshots.hasLabelSince(portfolio.id, AUTOMATIC_LABEL, since);
      if (taken.error) throw taken.error;
      if (taken.data) {
        summary.alreadyTaken++;
        continue;
      }

      const holdings = await deps.portfolios.listHoldings(portfolio.id, false);
      if (holdings.error) throw holdings.error;
      if (holdings.data.length === 0) {
        summary.empty++;
        continue;
      }

      const outcome = await createSnapshot(
        portfolio.id,
        { label: AUTOMATIC_LABEL },
        deps.portfolios,
        deps.snapshots,
        deps.prices,
        deps.onError,
        deps.refresh,
        deps.termDeposits,
      );
      if (outcome.status === 201) summary.created++;
      else throw new Error(`createSnapshot respondió ${outcome.status}`);
    } catch (error) {
      // Un portfolio que falla no frena a los demás.
      summary.failed++;
      deps.onError({ portfolioId: portfolio.id, error });
    }
  }
  return summary;
}
