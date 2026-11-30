// Tipo de cambio peso/dólar (tarea 5.13, issue #94). Se usa el dólar MEP
// (bolsa), que es el que corresponde a CEDEAR y acciones. Se guarda en
// price_cache como un activo más (USDARS, forex, en ARS), así lo refresca y
// lo cachea el mismo mecanismo que los precios.
//
// Con el tipo de cambio, un precio en ARS vale en un portfolio en USD (y al
// revés): un CEDEAR deja de quedar "sin precio". Otras monedas no se
// convierten.

import { divide, mul, toString } from "./decimal";
import type { PriceRow } from "./dashboard";
import type { Asset } from "./prices";

export const FX_ASSET: Asset = { symbol: "USDARS", assetClass: "forex" };

export interface FxRate {
  // Pesos por dólar.
  rate: string;
  source: string;
  fetchedAt: string;
}

export const isFxRow = (row: Pick<PriceRow, "symbol" | "asset_class">) =>
  row.symbol.toUpperCase() === FX_ASSET.symbol && row.asset_class === FX_ASSET.assetClass;

// La cotización más reciente de USDARS en pesos.
export function latestFx(rows: PriceRow[]): FxRate | null {
  const fx = rows
    .filter((r) => isFxRow(r) && r.currency.toUpperCase() === "ARS")
    .sort((a, b) => Date.parse(b.fetched_at) - Date.parse(a.fetched_at))[0];
  return fx ? { rate: fx.price, source: fx.source, fetchedAt: fx.fetched_at } : null;
}

// Pasa un monto de una moneda a la otra (solo ARS⇄USD). null si no se puede.
export function convert(amount: string, from: string, to: string, fx: FxRate | null): string | null {
  const [f, t] = [from.toUpperCase(), to.toUpperCase()];
  if (f === t) return amount;
  if (!fx) return null;
  if (f === "USD" && t === "ARS") return toString(mul(amount, fx.rate));
  if (f === "ARS" && t === "USD") {
    const result = divide(amount, fx.rate, 8);
    return result ? toString(result) : null;
  }
  return null;
}

// La otra moneda del par para mostrar el total en las dos.
export const otherCurrency = (currency: string) =>
  currency.toUpperCase() === "USD" ? "ARS" : currency.toUpperCase() === "ARS" ? "USD" : null;
