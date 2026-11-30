// Formato para mostrar. Los montos llegan como string decimal exacto; acá se
// convierten a number solo para presentarlos (la precisión de cálculo ya la
// garantizó el backend).

const SOURCE_TYPES: Record<string, string> = {
  exchange: "Exchange",
  wallet: "Wallet",
  broker: "Broker",
  bank: "Banco",
  other: "Otra",
};

const ASSET_CLASSES: Record<string, string> = {
  crypto: "Cripto",
  stock: "Acciones",
  etf: "ETF",
  forex: "Divisas",
  cedear: "CEDEAR",
  other: "Otros",
};

export function money(value: string, currency: string): string {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

// Con signo explícito, para ganancias y pérdidas.
export function signedMoney(value: string, currency: string): string {
  const n = Number(value);
  const formatted = money(String(Math.abs(n)), currency);
  return n > 0 ? `+${formatted}` : n < 0 ? `−${formatted}` : formatted;
}

export function percent(value: string | null, signed = false): string {
  if (value === null) return "—";
  const n = Number(value);
  const text = `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(Math.abs(n))} %`;
  if (!signed) return text;
  return n > 0 ? `+${text}` : n < 0 ? `−${text}` : text;
}

export function dateTime(iso: string): string {
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

export const sourceTypeLabel = (type: string) => SOURCE_TYPES[type] ?? type;
export const assetClassLabel = (assetClass: string) => ASSET_CLASSES[assetClass] ?? assetClass;

// Opciones de los selectores, en el orden en que se muestran. Los valores son
// los que admite el CHECK de la base.
export const SOURCE_TYPE_OPTIONS = Object.entries(SOURCE_TYPES).map(([value, label]) => ({ value, label }));
// Monedas base para un portfolio (issue #91). Los precios de Mercado vienen en
// USD (cripto, acciones, ETF) o ARS (CEDEAR): un lote se valúa solo si el
// precio está en la moneda del portfolio.
export const CURRENCY_OPTIONS = [
  { value: "USD", label: "USD · Dólar estadounidense" },
  { value: "ARS", label: "ARS · Peso argentino" },
  { value: "EUR", label: "EUR · Euro" },
  { value: "BRL", label: "BRL · Real brasileño" },
];

export const ASSET_CLASS_OPTIONS = ["crypto", "stock", "etf", "cedear", "forex", "other"].map((value) => ({
  value,
  label: ASSET_CLASSES[value]!,
}));

// Cantidades de activos: hasta 8 decimales (cripto), sin ceros de más.
export function quantity(value: string): string {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8 }).format(Number(value));
}

// Fecha de un timestamptz guardado a partir de un <input type="date">. Se
// toma la parte de la fecha tal cual: convertirla a hora local la correría un
// día hacia atrás en Argentina (medianoche UTC son las 21 h del día anterior).
export function day(iso: string): string {
  const [year, month, date] = iso.slice(0, 10).split("-");
  return `${date}/${month}/${year}`;
}
