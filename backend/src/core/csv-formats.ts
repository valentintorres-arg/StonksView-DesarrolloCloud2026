// Formatos de CSV de exchanges y brokers (tarea 5.20, issue #110).
//
// Traduce el CSV que exporta cada plataforma a las filas del formato propio
// (symbol, asset_class, quantity, …). Después se validan igual que el alta
// manual, con la regla de todo o nada de csv-import.
//
// - Binance: historial de operaciones spot ("Trade History"). Cada compra es
//   un lote; las ventas se informan como salteadas (se registran como venta).
// - Brokers argentinos (IOL, Balanz, Bull Market, Cocos…): columnas en
//   español. Con columna de tipo de operación se toman las compras; sin ella
//   se toma cada fila como una tenencia (reporte de cartera).

export type CsvFormat = "stonksview" | "binance" | "broker_ar";

export const FORMAT_LABEL: Record<CsvFormat, string> = {
  stonksview: "StonksView",
  binance: "Binance",
  broker_ar: "Broker argentino",
};

export interface FormatOptions {
  // Sede de los lotes importados; por defecto el nombre de la plataforma.
  sourceName?: string;
  // Clase de activo para los brokers (por defecto CEDEAR).
  assetClass?: string;
}

export interface Candidate {
  line: number;
  values: Record<string, string | undefined>;
}

export interface Skipped {
  line: number;
  reason: string;
}

export interface Translation {
  format: Exclude<CsvFormat, "stonksview">;
  candidates: Candidate[];
  skipped: Skipped[];
  // Error de la fila que impide traducirla (por ejemplo, un par desconocido).
  errors: Array<{ line: number; field?: string; message: string }>;
}

type Row = { line: number; cells: string[] };

// Encabezados sin tildes, en minúsculas y sin espacios de más.
export function normalizeHeader(header: string): string {
  return header
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function finder(headers: string[]) {
  return (aliases: string[]) => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx >= 0) return idx;
    }
    return -1;
  };
}

// ---------- Detección ----------

const BINANCE_V1 = ["date(utc)", "pair", "side", "price", "executed"];
const BINANCE_V2 = ["date(utc)", "market", "type", "price", "amount"];

const AR = {
  symbol: ["simbolo", "especie", "ticker", "instrumento", "activo"],
  quantity: ["cantidad", "cantidad nominal", "nominales", "cantidad nominales", "titulos"],
  price: ["precio", "precio promedio", "precio unitario", "precio de compra", "ppc", "precio compra"],
  date: ["fecha", "fecha operacion", "fecha operada", "fecha concertacion", "fecha de concertacion", "fecha liquidacion", "fecha de operacion"],
  side: ["tipo", "tipo operacion", "tipo de operacion", "operacion", "movimiento"],
  fee: ["comision", "comisiones", "aranceles", "arancel", "gastos"],
};

export function detectFormat(rawHeaders: string[]): CsvFormat | null {
  const headers = rawHeaders.map(normalizeHeader);
  if (["symbol", "asset_class", "quantity"].every((h) => headers.includes(h))) return "stonksview";
  if (BINANCE_V1.every((h) => headers.includes(h)) || BINANCE_V2.every((h) => headers.includes(h))) return "binance";
  const find = finder(headers);
  if (find(AR.symbol) >= 0 && find(AR.quantity) >= 0) return "broker_ar";
  return null;
}

// ---------- Números y fechas ----------

// "1.234,56" (AR), "1,234.56" (EN), "0.001" o "0,001" → "1234.56" / "0.001".
export function parseNumber(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw.replace(/[\s$]|US\$|ARS|USD/g, "").replace(/^\((.*)\)$/, "-$1");
  if (value === "" || value === "-") return undefined;
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    value = lastComma > lastDot ? value.replace(/\./g, "").replace(",", ".") : value.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // Una sola coma: decimal. Varias: separador de miles.
    value = (value.match(/,/g)?.length ?? 0) > 1 ? value.replace(/,/g, "") : value.replace(",", ".");
  }
  return value;
}

// "dd/mm/aaaa", "aaaa-mm-dd" o "aaaa-mm-dd hh:mm:ss" → "aaaa-mm-dd".
export function parseDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ar = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(raw.trim());
  if (ar) {
    const year = ar[3]!.length === 2 ? `20${ar[3]}` : ar[3]!;
    return `${year}-${ar[2]!.padStart(2, "0")}-${ar[1]!.padStart(2, "0")}`;
  }
  return raw.trim();
}

// ---------- Binance ----------

// Monedas de cotización, de la más larga a la más corta para no cortar mal
// (FDUSD antes que USD).
const QUOTES = ["FDUSD", "USDT", "USDC", "BUSD", "TUSD", "DAI", "USD", "BTC", "ETH", "BNB", "EUR", "BRL", "ARS", "TRY"];
// Las que se toman como dólares para el costo base.
const USD_QUOTES = new Set(["FDUSD", "USDT", "USDC", "BUSD", "TUSD", "DAI", "USD"]);

export function splitPair(pair: string): { base: string; quote: string } | null {
  const clean = pair.replace(/[-_/]/g, "").toUpperCase();
  for (const quote of QUOTES) {
    if (clean.endsWith(quote) && clean.length > quote.length) return { base: clean.slice(0, -quote.length), quote };
  }
  return null;
}

// "0.00100000BTC" → { amount: "0.00100000", asset: "BTC" }.
function amountWithAsset(raw: string | undefined): { amount?: string; asset?: string } {
  const match = /^([0-9.,]+)\s*([A-Za-z]*)$/.exec((raw ?? "").trim());
  if (!match) return {};
  return { amount: parseNumber(match[1]), asset: match[2]?.toUpperCase() || undefined };
}

function translateBinance(headers: string[], rows: Row[], options: FormatOptions): Translation {
  const find = finder(headers);
  const col = {
    date: find(["date(utc)"]),
    pair: find(["pair", "market"]),
    side: find(["side", "type"]),
    price: find(["price"]),
    // V1: "Executed" es la cantidad con el activo pegado; V2: "Amount".
    executed: find(["executed"]),
    amount: headers.includes("executed") ? -1 : find(["amount"]),
    fee: find(["fee"]),
    feeCoin: find(["fee coin"]),
  };
  const out: Translation = { format: "binance", candidates: [], skipped: [], errors: [] };

  for (const row of rows) {
    const cell = (idx: number) => (idx >= 0 ? row.cells[idx] : undefined);
    const side = (cell(col.side) ?? "").toUpperCase();
    if (side !== "BUY") {
      out.skipped.push({ line: row.line, reason: side === "SELL" ? "Venta: registrala desde Vender" : `Operación "${side || "vacía"}" ignorada` });
      continue;
    }
    const pair = splitPair(cell(col.pair) ?? "");
    if (!pair) {
      out.errors.push({ line: row.line, field: "pair", message: `No se reconoce el par "${cell(col.pair) ?? ""}"` });
      continue;
    }
    const qty = col.executed >= 0 ? amountWithAsset(cell(col.executed)).amount : parseNumber(cell(col.amount));
    const fee = amountWithAsset(cell(col.fee));
    const feeAsset = (cell(col.feeCoin) ?? fee.asset ?? "").toUpperCase();
    const price = parseNumber(cell(col.price));
    const isUsd = USD_QUOTES.has(pair.quote);

    // La comisión cuenta solo si se cobró en la moneda de cotización
    // (dólares). Si se cobró en el mismo activo, se descuenta de la cantidad.
    let quantity = qty;
    let feeValue: string | undefined;
    const notes: string[] = [`Importado de Binance (${pair.base}/${pair.quote})`];
    if (fee.amount && Number(fee.amount) > 0) {
      if (feeAsset === pair.quote && isUsd) feeValue = fee.amount;
      else if (feeAsset === pair.base && quantity) quantity = (Number(quantity) - Number(fee.amount)).toFixed(12).replace(/\.?0+$/, "");
      else notes.push(`comisión ${fee.amount} ${feeAsset}`);
    }
    if (!isUsd) notes.push(`precio en ${pair.quote}: ${price ?? "?"}`);

    out.candidates.push({
      line: row.line,
      values: {
        symbol: pair.base,
        asset_class: "crypto",
        quantity,
        cost_basis: isUsd ? price : undefined,
        fee: feeValue,
        source_type: "exchange",
        source_name: options.sourceName || "Binance",
        acquired_at: parseDate(cell(col.date)),
        notes: notes.join(" · "),
      },
    });
  }
  return out;
}

// ---------- Brokers argentinos ----------

function translateBroker(headers: string[], rows: Row[], options: FormatOptions): Translation {
  const find = finder(headers);
  const col = {
    symbol: find(AR.symbol),
    quantity: find(AR.quantity),
    price: find(AR.price),
    date: find(AR.date),
    side: find(AR.side),
    fee: find(AR.fee),
  };
  const out: Translation = { format: "broker_ar", candidates: [], skipped: [], errors: [] };
  const assetClass = options.assetClass || "cedear";

  for (const row of rows) {
    const cell = (idx: number) => (idx >= 0 ? row.cells[idx] : undefined);
    if (col.side >= 0) {
      const side = normalizeHeader(cell(col.side) ?? "");
      if (!side.includes("compra")) {
        out.skipped.push({
          line: row.line,
          reason: side.includes("venta") ? "Venta: registrala desde Vender" : `Movimiento "${cell(col.side) ?? ""}" ignorado`,
        });
        continue;
      }
    }
    const symbol = (cell(col.symbol) ?? "").replace(/\s+-.*$/, "").trim();
    const fee = parseNumber(cell(col.fee));
    out.candidates.push({
      line: row.line,
      values: {
        symbol,
        asset_class: assetClass,
        quantity: parseNumber(cell(col.quantity))?.replace(/^-/, ""),
        cost_basis: parseNumber(cell(col.price)),
        fee: fee?.replace(/^-/, ""),
        source_type: "broker",
        source_name: options.sourceName || "Broker",
        acquired_at: parseDate(cell(col.date)),
        notes: "Importado de broker",
      },
    });
  }
  return out;
}

export function translate(format: Exclude<CsvFormat, "stonksview">, rawHeaders: string[], rows: Row[], options: FormatOptions): Translation {
  const headers = rawHeaders.map(normalizeHeader);
  return format === "binance" ? translateBinance(headers, rows, options) : translateBroker(headers, rows, options);
}
