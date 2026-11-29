"use client";

import { useMemo, useState } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { api, type MarketQuote } from "@/lib/api";
import { assetClassLabel, dateTime, money, percent } from "@/lib/format";
import { useLoad } from "@/lib/use-load";

type SearchAssetClass = "crypto" | "stock" | "etf" | "cedear";
type FilterKey = "all" | "favorites" | "portfolio" | SearchAssetClass;

interface CatalogAsset {
  symbol: string;
  name: string;
  assetClass: SearchAssetClass;
  aliases?: string[];
}

interface FavoriteAsset {
  symbol: string;
  assetClass: string;
}

const FAVORITES_STORAGE_KEY = "stonksview:market-favorites";

const MARKET_CATALOG: CatalogAsset[] = [
  // Cripto
  { symbol: "BTC", name: "Bitcoin", assetClass: "crypto" },
  { symbol: "ETH", name: "Ethereum", assetClass: "crypto" },
  { symbol: "SOL", name: "Solana", assetClass: "crypto" },
  { symbol: "ADA", name: "Cardano", assetClass: "crypto" },
  { symbol: "XRP", name: "Ripple", assetClass: "crypto" },
  { symbol: "BNB", name: "BNB", assetClass: "crypto", aliases: ["Binance Coin"] },
  { symbol: "DOGE", name: "Dogecoin", assetClass: "crypto" },
  { symbol: "AVAX", name: "Avalanche", assetClass: "crypto" },
  { symbol: "DOT", name: "Polkadot", assetClass: "crypto" },
  { symbol: "LINK", name: "Chainlink", assetClass: "crypto" },
  { symbol: "USDT", name: "Tether", assetClass: "crypto", aliases: ["Dolar cripto"] },
  { symbol: "USDC", name: "USD Coin", assetClass: "crypto", aliases: ["Dolar cripto"] },

  // ETFs
  { symbol: "SPY", name: "S&P 500 ETF (SPDR)", assetClass: "etf", aliases: ["S&P 500", "SP500", "SYP500", "S&P500"] },
  { symbol: "VOO", name: "Vanguard S&P 500 ETF", assetClass: "etf", aliases: ["S&P 500", "SP500", "SYP500"] },
  { symbol: "QQQ", name: "Nasdaq 100 ETF", assetClass: "etf", aliases: ["Nasdaq", "NDX"] },
  { symbol: "DIA", name: "Dow Jones ETF", assetClass: "etf", aliases: ["Dow Jones"] },
  { symbol: "IWM", name: "Russell 2000 ETF", assetClass: "etf" },
  { symbol: "GLD", name: "Oro ETF (SPDR Gold)", assetClass: "etf", aliases: ["Gold", "Oro"] },

  // Acciones
  { symbol: "AAPL", name: "Apple", assetClass: "stock" },
  { symbol: "MSFT", name: "Microsoft", assetClass: "stock" },
  { symbol: "NVDA", name: "Nvidia", assetClass: "stock" },
  { symbol: "GOOGL", name: "Alphabet (Google)", assetClass: "stock", aliases: ["Google"] },
  { symbol: "AMZN", name: "Amazon", assetClass: "stock" },
  { symbol: "META", name: "Meta Platforms", assetClass: "stock", aliases: ["Facebook"] },
  { symbol: "TSLA", name: "Tesla", assetClass: "stock" },
  { symbol: "AMD", name: "AMD", assetClass: "stock" },
  { symbol: "NFLX", name: "Netflix", assetClass: "stock" },
  { symbol: "KO", name: "Coca-Cola", assetClass: "stock", aliases: ["Coca Cola"] },
  { symbol: "MELI", name: "Mercado Libre", assetClass: "stock", aliases: ["MercadoLibre"] },

  // CEDEARs
  { symbol: "SPY", name: "S&P 500 (CEDEAR)", assetClass: "cedear", aliases: ["S&P 500", "SP500", "SYP500", "S&P500"] },
  { symbol: "MELI", name: "Mercado Libre (CEDEAR)", assetClass: "cedear", aliases: ["MercadoLibre"] },
  { symbol: "KO", name: "Coca-Cola (CEDEAR)", assetClass: "cedear", aliases: ["Coca Cola"] },
  { symbol: "AAPL", name: "Apple (CEDEAR)", assetClass: "cedear" },
  { symbol: "NVDA", name: "Nvidia (CEDEAR)", assetClass: "cedear" },
  { symbol: "TSLA", name: "Tesla (CEDEAR)", assetClass: "cedear" },
  { symbol: "GOOGL", name: "Google (CEDEAR)", assetClass: "cedear", aliases: ["Alphabet"] },
  { symbol: "AMZN", name: "Amazon (CEDEAR)", assetClass: "cedear" },
  { symbol: "MSFT", name: "Microsoft (CEDEAR)", assetClass: "cedear" },
];

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: "all", label: "Todos" },
  { key: "favorites", label: "Favoritos" },
  { key: "portfolio", label: "En cartera" },
  { key: "crypto", label: "Cripto" },
  { key: "stock", label: "Acciones" },
  { key: "etf", label: "ETF" },
  { key: "cedear", label: "CEDEAR" },
];

const SEARCH_CLASSES: Array<{ value: SearchAssetClass; label: string }> = [
  { value: "crypto", label: "Cripto" },
  { value: "stock", label: "Acción" },
  { value: "etf", label: "ETF" },
  { value: "cedear", label: "CEDEAR" },
];

function assetKey(symbol: string, assetClass: string): string {
  return `${assetClass}:${symbol.toUpperCase()}`;
}

function normalizeQuery(text: string): string {
  return text
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function isSearchableClass(value: string): value is SearchAssetClass {
  return value === "crypto" || value === "stock" || value === "etf" || value === "cedear";
}

function loadFavorites(): FavoriteAsset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FavoriteAsset =>
        typeof item === "object" &&
        item !== null &&
        typeof item.symbol === "string" &&
        typeof item.assetClass === "string",
    );
  } catch {
    return [];
  }
}

export function MarketScreen() {
  const [searchInput, setSearchInput] = useState("");
  const [searchClass, setSearchClass] = useState<SearchAssetClass>("stock");
  const [activeSearch, setActiveSearch] = useState<{ symbol: string; assetClass: string } | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteAsset[]>(loadFavorites);

  const favoriteKeys = useMemo(
    () => new Set(favorites.map((f) => assetKey(f.symbol, f.assetClass))),
    [favorites],
  );

  const [data, , reload] = useLoad(
    () =>
      api.market({
        ...(activeSearch ?? {}),
        extra: favorites,
      }),
    [activeSearch?.symbol, activeSearch?.assetClass],
  );

  function toggleFavorite(symbol: string, assetClass: string) {
    const key = assetKey(symbol, assetClass);
    setFavorites((prev) => {
      const exists = prev.some((f) => assetKey(f.symbol, f.assetClass) === key);
      const next = exists
        ? prev.filter((f) => assetKey(f.symbol, f.assetClass) !== key)
        : [...prev, { symbol: symbol.toUpperCase(), assetClass }];
      try {
        window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Si localStorage está bloqueado, se mantiene en memoria.
      }
      return next;
    });
  }

  const suggestions = useMemo(() => {
    const map = new Map<string, CatalogAsset>();
    for (const item of MARKET_CATALOG) {
      map.set(`${item.assetClass}:${item.symbol}`, item);
    }
    if (data.state === "ready") {
      for (const item of data.data.items) {
        if (!isSearchableClass(item.assetClass)) continue;
        const key = `${item.assetClass}:${item.symbol}`;
        if (!map.has(key)) {
          map.set(key, {
            symbol: item.symbol,
            name: item.inPortfolio ? "En tu cartera" : assetClassLabel(item.assetClass),
            assetClass: item.assetClass,
          });
        }
      }
    }

    const all = [...map.values()];
    const q = normalizeQuery(searchInput);
    if (!q) return all.slice(0, 8);

    return all
      .filter((item) => {
        if (normalizeQuery(item.symbol).includes(q)) return true;
        if (normalizeQuery(item.name).includes(q)) return true;
        return item.aliases?.some((a) => normalizeQuery(a).includes(q)) ?? false;
      })
      .slice(0, 8);
  }, [searchInput, data]);

  const visibleItems = useMemo(() => {
    if (data.state !== "ready") return [];
    const q = normalizeQuery(searchInput);
    const catalogByKey = new Map(MARKET_CATALOG.map((c) => [`${c.assetClass}:${c.symbol}`, c]));

    const filtered = data.data.items.filter((item) => {
      const key = assetKey(item.symbol, item.assetClass);
      if (filter === "favorites" && !favoriteKeys.has(key)) return false;
      if (filter === "portfolio" && !item.inPortfolio) return false;
      if (filter !== "all" && filter !== "favorites" && filter !== "portfolio" && item.assetClass !== filter) {
        return false;
      }
      if (!q || activeSearch) return true;

      if (normalizeQuery(item.symbol).includes(q)) return true;
      const entry = catalogByKey.get(`${item.assetClass}:${item.symbol}`);
      if (!entry) return false;
      if (normalizeQuery(entry.name).includes(q)) return true;
      return entry.aliases?.some((a) => normalizeQuery(a).includes(q)) ?? false;
    });

    // Los favoritos siempre aparecen primeros (salvo el resultado recién buscado).
    const searchedKey = activeSearch ? assetKey(activeSearch.symbol, activeSearch.assetClass) : null;
    return [...filtered].sort((a, b) => {
      const keyA = assetKey(a.symbol, a.assetClass);
      const keyB = assetKey(b.symbol, b.assetClass);
      if (searchedKey) {
        const aSearched = keyA === searchedKey ? 0 : 1;
        const bSearched = keyB === searchedKey ? 0 : 1;
        if (aSearched !== bSearched) return aSearched - bSearched;
      }
      const aFav = favoriteKeys.has(keyA) ? 0 : 1;
      const bFav = favoriteKeys.has(keyB) ? 0 : 1;
      return aFav - bFav;
    });
  }, [data, filter, searchInput, activeSearch, favoriteKeys]);

  const hasStale = data.state === "ready" && data.data.items.some((i) => i.stale);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setDropdownOpen(false);
    const sym = searchInput.trim().toUpperCase();
    if (!sym) {
      setActiveSearch(null);
      return;
    }
    setFilter("all");
    setActiveSearch({ symbol: sym, assetClass: searchClass });
  }

  function handleSelectSuggestion(item: CatalogAsset) {
    setSearchInput(item.symbol);
    setSearchClass(item.assetClass);
    setFilter("all");
    setDropdownOpen(false);
    setActiveSearch({ symbol: item.symbol, assetClass: item.assetClass });
  }

  function clearSearch() {
    setSearchInput("");
    setActiveSearch(null);
    setDropdownOpen(false);
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Mercado</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Cotizaciones actuales de cripto, acciones, ETF y CEDEAR (cache de 5 minutos).
          </p>
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={data.state === "loading"}
          className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          {data.state === "loading" ? "Actualizando…" : "Actualizar"}
        </button>
      </div>

      <form
        onSubmit={handleSearch}
        className="mt-6 flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
      >
        <div className="relative min-w-[200px] flex-1">
          <input
            type="text"
            autoComplete="off"
            placeholder="Buscar activo (ej. S&P 500, Cardano, TSLA)…"
            value={searchInput}
            onFocus={() => setDropdownOpen(true)}
            onBlur={() => setDropdownOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setDropdownOpen(false);
            }}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setDropdownOpen(true);
              if (!e.target.value.trim()) setActiveSearch(null);
            }}
            className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
          />

          {dropdownOpen && suggestions.length > 0 && (
            <ul
              role="listbox"
              className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-950"
            >
              {suggestions.map((item) => (
                <li
                key={`${item.assetClass}:${item.symbol}`}
                role="option"
                aria-selected={activeSearch?.symbol === item.symbol && activeSearch?.assetClass === item.assetClass}
              >
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(item);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold">{item.symbol}</span>
                      <span className="ml-2 truncate text-xs text-neutral-500">{item.name}</span>
                    </div>
                    <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                      {assetClassLabel(item.assetClass)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <select
          aria-label="Clase de activo"
          value={searchClass}
          onChange={(e) => setSearchClass(e.target.value as SearchAssetClass)}
          className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
        >
          {SEARCH_CLASSES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="cursor-pointer rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Consultar
        </button>
        {activeSearch && (
          <button
            type="button"
            onClick={clearSearch}
            className="cursor-pointer rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
          >
            Limpiar
          </button>
        )}
      </form>

      <div className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                active
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "border border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
              }`}
            >
              {f.label}
              {f.key === "favorites" && favorites.length > 0 ? ` (${favorites.length})` : ""}
            </button>
          );
        })}
      </div>

      {hasStale && (
        <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          Algunos precios provienen del último valor en cache porque un proveedor no respondió a tiempo.
        </p>
      )}

      <div className="mt-4">
        {data.state === "loading" && <Status>Cargando cotizaciones…</Status>}
        {data.state === "error" && <ErrorBox message={data.message} onRetry={reload} />}
        {data.state === "ready" && visibleItems.length === 0 && (
          <p className="text-sm text-neutral-500">
            {filter === "favorites"
              ? "Todavía no marcaste ningún activo como favorito. Tocá la estrella (☆) en cualquier fila para fijarlo acá."
              : "No hay activos que coincidan con el filtro."}
          </p>
        )}
        {data.state === "ready" && visibleItems.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
            <table className="w-full text-sm">
              <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500 dark:border-neutral-800">
                <tr>
                  <th className="w-8 px-2 py-2" aria-label="Favorito" />
                  <th className="px-3 py-2 font-medium">Activo</th>
                  <th className="px-3 py-2 font-medium">Clase</th>
                  <th className="px-3 py-2 text-right font-medium">Precio</th>
                  <th className="px-3 py-2 text-right font-medium">Variación 24 h</th>
                  <th className="px-3 py-2 text-right font-medium">Actualizado</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => (
                  <MarketRow
                    key={`${item.assetClass}:${item.symbol}`}
                    item={item}
                    isFavorite={favoriteKeys.has(assetKey(item.symbol, item.assetClass))}
                    onToggleFavorite={() => toggleFavorite(item.symbol, item.assetClass)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function MarketRow({
  item,
  isFavorite,
  onToggleFavorite,
}: {
  item: MarketQuote;
  isFavorite: boolean;
  onToggleFavorite: () => void;
}) {
  const changeNum = item.changePercent24h !== null ? Number(item.changePercent24h) : null;
  const changeColor =
    changeNum === null || changeNum === 0
      ? "text-neutral-500"
      : changeNum > 0
        ? "text-emerald-700 dark:text-emerald-400"
        : "text-red-700 dark:text-red-400";
  const arrow = changeNum === null || changeNum === 0 ? "" : changeNum > 0 ? "▲ " : "▼ ";

  return (
    <tr className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
      <td className="px-2 py-3 text-center">
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-label={isFavorite ? `Quitar ${item.symbol} de favoritos` : `Agregar ${item.symbol} a favoritos`}
          aria-pressed={isFavorite}
          className={`cursor-pointer text-base leading-none transition ${
            isFavorite ? "text-amber-500 hover:text-amber-600" : "text-neutral-400 hover:text-amber-500"
          }`}
        >
          {isFavorite ? "★" : "☆"}
        </button>
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center gap-2">
          <span className="font-semibold">{item.symbol}</span>
          {item.inPortfolio && (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              En cartera
            </span>
          )}
        </div>
      </td>
      <td className="px-3 py-3 text-neutral-600 dark:text-neutral-400">{assetClassLabel(item.assetClass)}</td>
      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
        {item.price && item.currency ? (
          <>
            <span className="font-medium">{money(item.price, item.currency)}</span>
            <span className="ml-1.5 text-xs text-neutral-500">{item.currency}</span>
          </>
        ) : (
          <span className="text-xs text-neutral-500">Sin cotización</span>
        )}
      </td>
      <td className={`whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums ${changeColor}`}>
        {item.changePercent24h !== null ? `${arrow}${percent(item.changePercent24h, true)}` : "—"}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right text-xs text-neutral-500">
        {item.fetchedAt ? (
          <span className="inline-flex items-center gap-1.5">
            {dateTime(item.fetchedAt)}
            {item.stale && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                Cache
              </span>
            )}
          </span>
        ) : (
          "—"
        )}
      </td>
    </tr>
  );
}