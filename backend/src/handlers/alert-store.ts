import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AlertCheckStore,
  AlertStore,
  CachedPrice,
  NewPriceAlert,
  NewPushSubscription,
  PriceAlertPatch,
  PriceAlertRow,
  PushSubscriptionRow,
} from "../core/alerts";
import type { StoreResult } from "../core/portfolios";
import type { LockupCheckStore, UpcomingLockupRow } from "../core/lockups";
import { FX_ASSET, latestFx } from "../core/fx";
import type { PriceRow } from "../core/dashboard";
import type { MaturedDepositRow, TermDepositSettleStore } from "../core/term-deposits";

async function currentUserId(client: SupabaseClient): Promise<string | null> {
  const { data } = await client.auth.getUser();
  return data.user?.id ?? null;
}

export function supabaseAlertStore(client: SupabaseClient): AlertStore {
  return {
    async listAlerts(portfolioId: string): Promise<StoreResult<PriceAlertRow[]>> {
      const { data, error } = await client
        .from("price_alerts")
        .select("*")
        .eq("portfolio_id", portfolioId)
        .order("created_at", { ascending: false });
      if (error) return { data: null, error };
      return { data: (data ?? []) as PriceAlertRow[], error: null };
    },

    async createAlert(input: NewPriceAlert): Promise<StoreResult<PriceAlertRow>> {
      const userId = await currentUserId(client);
      const { data, error } = await client
        .from("price_alerts")
        .insert({ ...input, ...(userId ? { user_id: userId } : {}) })
        .select("*")
        .single();
      if (error) return { data: null, error };
      return { data: data as PriceAlertRow, error: null };
    },

    async updateAlert(id: string, patch: PriceAlertPatch): Promise<StoreResult<PriceAlertRow | null>> {
      const { data, error } = await client
        .from("price_alerts")
        .update(patch)
        .eq("id", id)
        .select("*")
        .maybeSingle();
      if (error) return { data: null, error };
      return { data: (data as PriceAlertRow | null) ?? null, error: null };
    },

    async deleteAlert(id: string): Promise<StoreResult<boolean>> {
      const { data, error } = await client.from("price_alerts").delete().eq("id", id).select("id");
      if (error) return { data: null, error };
      return { data: (data?.length ?? 0) > 0, error: null };
    },

    async upsertPushSubscription(input: NewPushSubscription): Promise<StoreResult<PushSubscriptionRow>> {
      const userId = await currentUserId(client);
      const { data, error } = await client
        .from("push_subscriptions")
        .upsert({ ...input, ...(userId ? { user_id: userId } : {}) }, { onConflict: "endpoint" })
        .select("*")
        .single();
      if (error) return { data: null, error };
      return { data: data as PushSubscriptionRow, error: null };
    },

    async deletePushSubscription(endpoint: string): Promise<StoreResult<boolean>> {
      const { data, error } = await client
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
        .select("id");
      if (error) return { data: null, error };
      return { data: (data?.length ?? 0) > 0, error: null };
    },
  };
}

export function supabaseServiceAlertCheckStore(): (AlertCheckStore & LockupCheckStore & TermDepositSettleStore) | null {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  const client = createClient(url, serviceKey, { auth: { persistSession: false } });

  return {
    async listActiveAlerts(): Promise<PriceAlertRow[]> {
      const { data, error } = await client.from("price_alerts").select("*").eq("active", true);
      if (error) throw error;
      return (data ?? []) as PriceAlertRow[];
    },

    async getPricesForSymbols(symbols: string[]): Promise<CachedPrice[]> {
      if (symbols.length === 0) return [];
      const { data, error } = await client
        .from("price_cache")
        .select("symbol, asset_class, price")
        .in("symbol", symbols);
      if (error) throw error;
      return (data ?? []) as CachedPrice[];
    },

    async markTriggered(alertId: string, triggeredAt: string): Promise<boolean> {
      const { data, error } = await client
        .from("price_alerts")
        .update({ active: false, triggered_at: triggeredAt })
        .eq("id", alertId)
        .eq("active", true)
        .select("id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },

    async listSubscriptionsForUser(userId: string): Promise<PushSubscriptionRow[]> {
      const { data, error } = await client.from("push_subscriptions").select("*").eq("user_id", userId);
      if (error) throw error;
      return (data ?? []) as PushSubscriptionRow[];
    },

    async deleteSubscriptionById(id: string): Promise<void> {
      const { error } = await client.from("push_subscriptions").delete().eq("id", id);
      if (error) throw error;
    },

    // Plazos fijos vencidos sin liquidar (issue #171), con dueño y moneda base.
    async listMaturedDeposits(today: string): Promise<MaturedDepositRow[]> {
      const { data, error } = await client
        .from("term_deposits")
        .select(
          "id, portfolio_id, user_id, kind, currency, amount::text, tna::text, start_date, maturity_date, source_name, source_type, settled_at, notes, created_at, portfolios!inner(base_currency)",
        )
        .eq("kind", "plazo_fijo")
        .is("settled_at", null)
        .lte("maturity_date", today);
      if (error) throw error;
      type Raw = Omit<MaturedDepositRow, "base_currency"> & {
        portfolios: { base_currency: string } | Array<{ base_currency: string }>;
      };
      return ((data ?? []) as unknown as Raw[]).map(({ portfolios, ...row }) => ({
        ...row,
        base_currency: (Array.isArray(portfolios) ? portfolios[0]?.base_currency : portfolios?.base_currency) ?? "USD",
      }));
    },

    async latestFx() {
      const { data, error } = await client
        .from("price_cache")
        .select("symbol, asset_class, source, price::text, currency, fetched_at")
        .eq("symbol", FX_ASSET.symbol)
        .eq("asset_class", FX_ASSET.assetClass);
      if (error) throw error;
      return latestFx((data ?? []) as PriceRow[]);
    },

    async settleTermDeposit(id: string, interest: string, receivedAt: string, symbol: string): Promise<boolean> {
      const { data, error } = await client.rpc("settle_term_deposit", {
        p_id: id,
        p_interest: interest,
        p_received_at: receivedAt,
        p_symbol: symbol,
      });
      if (error) throw error;
      return data === true;
    },

    async listUpcomingLockups(fromIso: string, toIso: string): Promise<UpcomingLockupRow[]> {
      const { data, error } = await client
        .from("holdings")
        .select("id, portfolio_id, symbol, asset_class, quantity::text, source_name, lockup_expiry, portfolios!inner(user_id)")
        .gt("quantity", 0)
        .not("lockup_expiry", "is", null)
        .gte("lockup_expiry", fromIso)
        .lte("lockup_expiry", toIso);
      if (error) throw error;
   
      type RawRow = Omit<UpcomingLockupRow, "user_id"> & {
        portfolios: { user_id: string } | Array<{ user_id: string }>;
      };
   
      return ((data ?? []) as unknown as RawRow[])
        .map((row) => {
          const userId = Array.isArray(row.portfolios) ? row.portfolios[0]?.user_id : row.portfolios?.user_id;
          if (!userId) return null;
          return {
            id: row.id,
            portfolio_id: row.portfolio_id,
            user_id: userId,
            symbol: row.symbol,
            asset_class: row.asset_class,
            quantity: row.quantity,
            source_name: row.source_name,
            lockup_expiry: row.lockup_expiry,
          };
        })
        .filter((row): row is UpcomingLockupRow => row !== null);
    },
  };
}