// PortfolioStore sobre Supabase con el cliente del usuario: RLS decide qué
// filas ve y puede tocar. Los numeric se piden como texto (`col::text`) para
// que no pasen por un number de JavaScript y pierdan decimales.

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import type { PriceRow, PriceStore } from "../core/dashboard";
import type { PriceWriter } from "../core/prices";
import type { CsvImportStore } from "../core/csv-import";
import type { HoldingRow, NewHolding, PortfolioRow, PortfolioStore, StoreResult } from "../core/portfolios";
import type { DailySnapshotStore } from "../core/daily-snapshots";
import type { HistoryCache, HistoryRow, HistoryWriter } from "../core/price-history";
import type { OperationsStore, SaleRow, TransferRow } from "../core/operations";
import type { SnapshotRow, SnapshotStore } from "../core/snapshots";
import type { IncomeRow, IncomeStore } from "../core/income";
import type { TermDepositRow, TermDepositStore } from "../core/term-deposits";


const PORTFOLIO_COLUMNS = "id, name, base_currency, created_at";

const HOLDING_COLUMNS =
  "id, portfolio_id, symbol, asset_class, quantity::text, cost_basis::text, fee::text, " +
  "source_type, source_name, acquired_at, lockup_expiry, ratio::text, notes, created_at, updated_at";

type Response<T> = { data: T | null; error: PostgrestError | null; status: number };

function result<T>({ data, error, status }: Response<T>, empty: T): StoreResult<T> {
  if (error) return { data: null, error: { code: error.code, message: error.message, status } };
  return { data: (data ?? empty) as T, error: null };
}

export function supabasePortfolioStore(client: SupabaseClient): PortfolioStore & CsvImportStore {
  return {
    async listPortfolios() {
      const response = await client
        .from("portfolios")
        .select(PORTFOLIO_COLUMNS)
        .order("created_at", { ascending: true });
      return result<PortfolioRow[]>(response as Response<PortfolioRow[]>, []);
    },

    async getPortfolio(id) {
      const response = await client.from("portfolios").select(PORTFOLIO_COLUMNS).eq("id", id).maybeSingle();
      return result<PortfolioRow | null>(response as Response<PortfolioRow>, null);
    },

    async createPortfolio(input) {
      // user_id lo completa la base con auth.uid() (default de la columna).
      const response = await client.from("portfolios").insert(input).select(PORTFOLIO_COLUMNS).single();
      return result<PortfolioRow>(response as Response<PortfolioRow>, null as never);
    },

    async renamePortfolio(id, name) {
      // Sin fila de vuelta = no existe o RLS no deja verlo: 404 arriba.
      const response = await client
        .from("portfolios")
        .update({ name })
        .eq("id", id)
        .select(PORTFOLIO_COLUMNS)
        .maybeSingle();
      return result<PortfolioRow | null>(response as Response<PortfolioRow>, null);
    },

    async deletePortfolio(id) {
      const response = await client.rpc("delete_portfolio", { p_portfolio_id: id });
      return response.error ? result<null>(response as Response<null>, null) : { data: null, error: null };
    },

    async listHoldings(portfolioId, includeClosed) {
      let query = client.from("holdings").select(HOLDING_COLUMNS).eq("portfolio_id", portfolioId);
      if (!includeClosed) query = query.gt("quantity", 0);
      const response = await query
        .order("symbol", { ascending: true })
        .order("acquired_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true });
      return result<HoldingRow[]>(response as Response<HoldingRow[]>, []);
    },

    async createHolding(input) {
      const response = await client.from("holdings").insert(input).select(HOLDING_COLUMNS).single();
      return result<HoldingRow>(response as Response<HoldingRow>, null as never);
    },
    
    async createHoldings(inputs: NewHolding[]) {
      const response = await client.from("holdings").insert(inputs).select(HOLDING_COLUMNS);
      return result<HoldingRow[]>(response as Response<HoldingRow[]>, []);
    },

    async updateHolding(id, patch) {
      // Sin fila de vuelta = no existe o RLS no deja verla: 404 arriba.
      const response = await client
        .from("holdings")
        .update(patch)
        .eq("id", id)
        .select(HOLDING_COLUMNS)
        .maybeSingle();
      return result<HoldingRow | null>(response as Response<HoldingRow>, null);
    },

    async deleteHolding(id) {
      const response = await client.from("holdings").delete().eq("id", id).select("id");
      const rows = result<{ id: string }[]>(response as Response<{ id: string }[]>, []);
      return rows.error ? rows : { data: rows.data.length > 0, error: null };
    },
  };
}

const SNAPSHOT_COLUMNS =
  "id, portfolio_id, label, total_value::text, total_cost_basis::text, by_asset_class, holdings, created_at";

// snapshots: RLS deja leer y agregar solo en portfolios propios.
export function supabaseSnapshotStore(client: SupabaseClient): SnapshotStore {
  return {
    async createSnapshot(input) {
      const response = await client.from("snapshots").insert(input).select(SNAPSHOT_COLUMNS).single();
      return result<SnapshotRow>(response as Response<SnapshotRow>, null as never);
    },

    async listSnapshots(portfolioId) {
      const response = await client
        .from("snapshots")
        .select(SNAPSHOT_COLUMNS)
        .eq("portfolio_id", portfolioId)
        .order("created_at", { ascending: true });
      return result<SnapshotRow[]>(response as Response<SnapshotRow[]>, []);
    },
  };
}

// Para la Lambda de fotos diarias (tarea 5.11): el SnapshotStore más el
// chequeo de si ya se tomó la foto automática del día.
export function supabaseDailySnapshotStore(client: SupabaseClient): DailySnapshotStore {
  return {
    ...supabaseSnapshotStore(client),
    async hasLabelSince(portfolioId, label, since) {
      const { count, error, status } = await client
        .from("snapshots")
        .select("id", { count: "exact", head: true })
        .eq("portfolio_id", portfolioId)
        .eq("label", label)
        .gte("created_at", since);
      if (error) return { data: null, error: { code: error.code, message: error.message, status } };
      return { data: (count ?? 0) > 0, error: null };
    },
  };
}

// transfers y sales: solo lectura acá; las escriben transfer_holding y
// sell_holding. RLS deja ver solo las de portfolios propios.
export function supabaseOperationsStore(client: SupabaseClient): OperationsStore {
  return {
    async listTransfers(portfolioId) {
      const response = await client
        .from("transfers")
        .select("id, symbol, quantity::text, from_holding_id, to_holding_id, from_source_name, to_source_name, created_at")
        .eq("portfolio_id", portfolioId);
      return result<TransferRow[]>(response as Response<TransferRow[]>, []);
    },

    async listSales(portfolioId) {
      const response = await client
        .from("sales")
        .select(
          "id, symbol, quantity::text, sale_price::text, proceeds::text, cost_basis::text, realized_gain::text, method, lots_consumed, sold_at",
        )
        .eq("portfolio_id", portfolioId);
      return result<SaleRow[]>(response as Response<SaleRow[]>, []);
    },
  };
}

// price_history_cache (tarea 5.12): lectura con el cliente del usuario,
// escritura con la service_role, igual que price_cache.
export function supabaseHistoryCache(client: SupabaseClient): HistoryCache {
  return {
    async get(symbol, assetClass, days) {
      const response = await client
        .from("price_history_cache")
        .select("symbol, asset_class, days, points, fetched_at")
        .eq("symbol", symbol)
        .eq("asset_class", assetClass)
        .eq("days", days)
        .maybeSingle();
      return result<HistoryRow | null>(response as Response<HistoryRow>, null);
    },
  };
}

export function supabaseHistoryWriter(client: SupabaseClient): HistoryWriter {
  return {
    async put(row) {
      const { error } = await client.from("price_history_cache").upsert(row, { onConflict: "symbol,asset_class,days" });
      if (error) throw new Error(`No se pudo guardar price_history_cache: ${error.message}`);
    },
  };
}

// price_cache es de lectura para cualquier usuario logueado (RLS).
export function supabasePriceStore(client: SupabaseClient): PriceStore {
  return {
    async pricesFor(symbols) {
      const response = await client
        .from("price_cache")
        .select("symbol, asset_class, source, price::text, currency, change_percent_24h::text, fetched_at")
        .in("symbol", symbols);
      return result<PriceRow[]>(response as Response<PriceRow[]>, []);
    },
  };
}

// Escritura de price_cache con el cliente de supabaseService (service_role).
export function supabasePriceWriter(client: SupabaseClient): PriceWriter {
  return {
    async upsert(rows) {
      const { error } = await client.from("price_cache").upsert(rows, { onConflict: "symbol,asset_class,source" });
      if (error) throw new Error(`No se pudo guardar price_cache: ${error.message}`);
    },
  };
}

// Cobros: dividendos, staking e intereses (tarea 5.14).
const INCOME_COLUMNS = "id, portfolio_id, symbol, asset_class, kind, amount::text, received_at, notes, created_at";

export function supabaseIncomeStore(client: SupabaseClient): IncomeStore {
  return {
    async listIncome(portfolioId) {
      const response = await client
        .from("income")
        .select(INCOME_COLUMNS)
        .eq("portfolio_id", portfolioId)
        .order("received_at", { ascending: false })
        .order("created_at", { ascending: false });
      return result<IncomeRow[]>(response as unknown as Response<IncomeRow[]>, []);
    },

    async createIncome(input) {
      const response = await client.from("income").insert(input).select(INCOME_COLUMNS).single();
      return result<IncomeRow>(response as unknown as Response<IncomeRow>, null as never);
    },

    async deleteIncome(id) {
      const response = await client.from("income").delete().eq("id", id).select("id");
      if (response.error) return result<boolean>(response as unknown as Response<boolean>, false);
      return { data: (response.data?.length ?? 0) > 0, error: null };
    },
  };
}

// Plazos fijos y FCI (issue #171).
const TERM_DEPOSIT_COLUMNS =
  "id, portfolio_id, kind, currency, amount::text, tna::text, start_date, maturity_date, source_name, source_type, settled_at, notes, created_at";

export function supabaseTermDepositStore(client: SupabaseClient): TermDepositStore {
  type R<T> = Response<T>;
  return {
    async listTermDeposits(portfolioId) {
      const response = await client
        .from("term_deposits")
        .select(TERM_DEPOSIT_COLUMNS)
        .eq("portfolio_id", portfolioId)
        .order("start_date", { ascending: false })
        .order("created_at", { ascending: false });
      return result<TermDepositRow[]>(response as unknown as R<TermDepositRow[]>, []);
    },

    async getTermDeposit(id) {
      const response = await client.from("term_deposits").select(TERM_DEPOSIT_COLUMNS).eq("id", id).maybeSingle();
      return result<TermDepositRow | null>(response as unknown as R<TermDepositRow | null>, null);
    },

    async createTermDeposit(input) {
      const response = await client.from("term_deposits").insert(input).select(TERM_DEPOSIT_COLUMNS).single();
      return result<TermDepositRow>(response as unknown as R<TermDepositRow>, null as never);
    },

    async updateTermDeposit(id, patch) {
      const response = await client
        .from("term_deposits")
        .update(patch)
        .eq("id", id)
        .select(TERM_DEPOSIT_COLUMNS)
        .maybeSingle();
      return result<TermDepositRow | null>(response as unknown as R<TermDepositRow | null>, null);
    },

    async deleteTermDeposit(id) {
      const response = await client.from("term_deposits").delete().eq("id", id).select("id");
      if (response.error) return result<boolean>(response as unknown as R<boolean>, false);
      return { data: (response.data?.length ?? 0) > 0, error: null };
    },
  };
}
