// Validación del formulario de venta (issue #82). Pura (sin React ni red)
// para poder probarla aparte. La API y sell_holding vuelven a validar todo;
// esto es para avisar antes.
//
// Una venta es por activo (símbolo + clase), no por lote: sell_holding consume
// los lotes en orden FIFO o LIFO, de todas las sedes o de una sola.

import type { Holding, SaleRequest } from "./api";
import { parseDecimal, sourceKey, todayIso } from "./holding-form";
import { compareDecimal } from "./transfer-form";

export const ALL_SOURCES = "";

export interface SellableAsset {
  key: string;
  symbol: string;
  assetClass: string;
  lots: Holding[];
}

export interface SaleFormValues {
  assetKey: string;
  // ALL_SOURCES o la clave (sourceKey) de una sede.
  source: string;
  quantity: string;
  price: string;
  method: "fifo" | "lifo";
  date: string;
}

export type SaleFormErrors = Partial<Record<keyof SaleFormValues, string>>;

export type SaleFormResult =
  | { ok: true; request: SaleRequest; all: boolean; estimatedProceeds: string }
  | { ok: false; errors: SaleFormErrors };

export const assetKeyOf = (lot: Pick<Holding, "symbol" | "assetClass">) => `${lot.assetClass}:${lot.symbol}`;

export function sellableAssets(lots: Holding[]): SellableAsset[] {
  const assets = new Map<string, SellableAsset>();
  for (const lot of lots) {
    const key = assetKeyOf(lot);
    const asset = assets.get(key) ?? { key, symbol: lot.symbol, assetClass: lot.assetClass, lots: [] };
    asset.lots.push(lot);
    assets.set(key, asset);
  }
  return [...assets.values()].sort((a, b) => a.symbol.localeCompare(b.symbol) || a.assetClass.localeCompare(b.assetClass));
}

// Lotes que puede consumir la venta según la sede elegida.
export function lotsInScope(asset: SellableAsset, source: string): Holding[] {
  return source === ALL_SOURCES ? asset.lots : asset.lots.filter((l) => sourceKey(l.sourceName) === source);
}

export function sumDecimals(values: string[]): string {
  const scale = Math.max(0, ...values.map((v) => (v.split(".")[1] ?? "").length));
  const total = values.reduce((acc, v) => {
    const [i = "0", f = ""] = v.split(".");
    return acc + BigInt(i + f.padEnd(scale, "0"));
  }, BigInt(0));
  return toDecimal(total, scale);
}

export function multiplyDecimals(a: string, b: string): string {
  const [ai = "0", af = ""] = a.split(".");
  const [bi = "0", bf = ""] = b.split(".");
  return toDecimal(BigInt(ai + af) * BigInt(bi + bf), af.length + bf.length);
}

function toDecimal(units: bigint, scale: number): string {
  if (scale === 0) return units.toString();
  const digits = units.toString().padStart(scale + 1, "0");
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return `${digits.slice(0, -scale)}${fraction ? `.${fraction}` : ""}`;
}

export function validateSale(values: SaleFormValues, asset: SellableAsset, today = todayIso()): SaleFormResult {
  const errors: SaleFormErrors = {};
  const lots = lotsInScope(asset, values.source);
  const available = sumDecimals(lots.map((l) => l.quantity));

  const quantity = parseDecimal(values.quantity);
  if (!values.quantity.trim()) errors.quantity = "Ingresá la cantidad a vender.";
  else if (quantity === null) errors.quantity = "Ingresá un número (ej. 0,5).";
  else if (compareDecimal(quantity, "0") <= 0) errors.quantity = "La cantidad tiene que ser mayor a 0.";
  else if (compareDecimal(quantity, available) > 0) errors.quantity = `No podés vender más de lo que tenés (${available.replace(".", ",")}).`;

  const price = parseDecimal(values.price);
  if (!values.price.trim()) errors.price = "Ingresá el precio de venta por unidad.";
  else if (price === null) errors.price = "Ingresá un número (ej. 65000).";

  if (!values.date) errors.date = "Elegí la fecha de la venta.";
  else if (values.date > today) errors.date = "La fecha no puede ser futura.";

  if (lots.some((l) => l.costBasis === null)) {
    errors.quantity ??= "Hay lotes sin costo base: cargalo en Editar antes de vender.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const request: SaleRequest = {
    portfolioId: asset.lots[0]!.portfolioId,
    symbol: asset.symbol,
    assetClass: asset.assetClass,
    quantity: quantity!,
    salePrice: price!,
    method: values.method,
    ...(values.source !== ALL_SOURCES ? { sourceName: lots[0]!.sourceName } : {}),
    // Hoy: la base usa la hora actual. Otro día: mediodía local de esa fecha.
    ...(values.date !== today ? { soldAt: new Date(`${values.date}T12:00:00`).toISOString() } : {}),
  };
  return {
    ok: true,
    request,
    all: compareDecimal(quantity!, available) === 0,
    estimatedProceeds: multiplyDecimals(quantity!, price!),
  };
}
