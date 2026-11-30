// Lambda programada (EventBridge) que guarda la foto diaria de cada
// portfolio (tarea 5.11, issue #92). Usa la service_role porque corre sin
// usuario: tiene que ver los portfolios de todos.

import { takeDailySnapshots } from "../core/daily-snapshots";
import {
  supabaseDailySnapshotStore,
  supabasePortfolioStore,
  supabasePriceStore,
  supabaseTermDepositStore,
} from "./portfolio-store";
import { defaultPriceRefreshDeps, priceRefresher } from "./price-refresh";
import { supabaseService } from "./supabase";

const priceDeps = defaultPriceRefreshDeps();

export async function handler() {
  const client = supabaseService();
  if (!client) {
    console.warn("DailySnapshotsFunction: falta SUPABASE_SERVICE_ROLE_KEY, se omite la ejecución.");
    return { skipped: true };
  }

  const summary = await takeDailySnapshots({
    portfolios: supabasePortfolioStore(client),
    snapshots: supabaseDailySnapshotStore(client),
    prices: supabasePriceStore(client),
    refresh: priceRefresher(priceDeps),
    termDeposits: supabaseTermDepositStore(client),
    onError: (error) => console.error("Foto diaria falló", error),
  });

  console.info(JSON.stringify({ msg: "daily_snapshots", ...summary }));
  return summary;
}
