// Motor determinístico de rebalanceo por clase de activo (issue #97).
//
// Función pura sin dependencias de React. Usa aritmética decimal exacta con
// BigInt sobre los montos que ya calculó el backend (GET /portfolios/{id}/metrics).

import type { AssetClassBreakdown, Position } from "./api";

interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

const BIG_ZERO = BigInt(0);
const BIG_ONE = BigInt(1);
const BIG_TWO = BigInt(2);
const BIG_TEN = BigInt(10);
const BIG_HUNDRED = BigInt(100);
const BIG_TEN_THOUSAND = BigInt(10000);

const ZERO: Decimal = { units: BIG_ZERO, scale: 0 };
const HUNDRED: Decimal = { units: BIG_HUNDRED, scale: 0 };
const DECIMAL_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

export const REBALANCE_CLASSES = ["crypto", "stock", "etf", "cedear", "forex", "other"] as const;
export type RebalanceClass = (typeof REBALANCE_CLASSES)[number];

export type RebalanceAction = "buy" | "sell" | "hold";

export interface RebalanceRow {
  assetClass: string;
  lots: number;
  currentValue: string;
  currentPercent: string;
  targetPercent: string;
  targetValue: string | null;
  deltaValue: string | null;
  diffPercent: string | null;
  action: RebalanceAction | null;
  amount: string | null;
  positions: Position[];
  estimatedUnits: string | null;
}

export interface RebalanceResult {
  valid: boolean;
  error: string | null;
  currentTotal: string;
  extraCash: string;
  projectedTotal: string;
  targetSum: string;
  remainingPercent: string;
  totalBuy: string;
  totalSell: string;
  rows: RebalanceRow[];
  operations: RebalanceRow[];
}

function pow10(n: number): bigint {
  return BigInt(`1${"0".repeat(n)}`);
}

function normalize(value: Decimal): Decimal {
  let { units, scale } = value;
  if (units === BIG_ZERO) return ZERO;
  while (scale > 0 && units % BIG_TEN === BIG_ZERO) {
    units /= BIG_TEN;
    scale -= 1;
  }
  return { units, scale };
}

function dec(input: string | number | Decimal): Decimal {
  if (typeof input === "object") return input;
  const text = String(input).trim();
  const match = DECIMAL_RE.exec(text);
  if (!match) throw new RangeError(`Número decimal inválido: "${text}"`);
  const [, sign = "", intPart = "0", fracPart = ""] = match;
  const units = BigInt(intPart + fracPart);
  return normalize({ units: sign === "-" ? -units : units, scale: fracPart.length });
}

function align(a: Decimal, b: Decimal): [Decimal, Decimal] {
  if (a.scale === b.scale) return [a, b];
  if (a.scale > b.scale) {
    return [a, { units: b.units * pow10(a.scale - b.scale), scale: a.scale }];
  }
  return [{ units: a.units * pow10(b.scale - a.scale), scale: b.scale }, b];
}

function add(a: Decimal, b: Decimal): Decimal {
  const [x, y] = align(a, b);
  return normalize({ units: x.units + y.units, scale: x.scale });
}

function sub(a: Decimal, b: Decimal): Decimal {
  const [x, y] = align(a, b);
  return normalize({ units: x.units - y.units, scale: x.scale });
}

function mul(a: Decimal, b: Decimal): Decimal {
  return normalize({ units: a.units * b.units, scale: a.scale + b.scale });
}

function abs(a: Decimal): Decimal {
  return a.units < BIG_ZERO ? { units: -a.units, scale: a.scale } : a;
}

function compare(a: Decimal, b: Decimal): -1 | 0 | 1 {
  const [x, y] = align(a, b);
  return x.units < y.units ? -1 : x.units > y.units ? 1 : 0;
}

function divide(a: Decimal, b: Decimal, digits: number): Decimal | null {
  if (b.units === BIG_ZERO) return null;
  let numerator = a.units * pow10(b.scale + digits);
  let denominator = b.units * pow10(a.scale);
  if (denominator < BIG_ZERO) {
    numerator = -numerator;
    denominator = -denominator;
  }
  let quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const absRemainder = remainder < BIG_ZERO ? -remainder : remainder;
  if (absRemainder * BIG_TWO >= denominator) quotient += numerator < BIG_ZERO ? -BIG_ONE : BIG_ONE;
  return normalize({ units: quotient, scale: digits });
}

function toString(a: Decimal): string {
  const negative = a.units < BIG_ZERO;
  const digits = (negative ? -a.units : a.units).toString().padStart(a.scale + 1, "0");
  const intPart = digits.slice(0, digits.length - a.scale);
  const fracPart = digits.slice(digits.length - a.scale);
  return `${negative ? "-" : ""}${intPart}${fracPart ? `.${fracPart}` : ""}`;
}

function toFixed(a: Decimal, digits: number): string {
  const rounded = divide(a, dec(1), digits) ?? ZERO;
  const text = toString(rounded);
  if (digits === 0) return text;
  const [intPart, fracPart = ""] = text.split(".");
  return `${intPart}.${fracPart.padEnd(digits, "0")}`;
}

// Acepta formato argentino ("1.234,50" / "33,33") o anglosajón ("1234.50").
// String vacío se interpreta como "0". Devuelve null si el texto es inválido.
export function parseUserDecimal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "0";
  if (/[^0-9.,]/.test(trimmed)) return null;

  const hasComma = trimmed.includes(",");
  const hasDot = trimmed.includes(".");
  let normalized: string;

  if (hasComma && hasDot) {
    if (trimmed.lastIndexOf(",") > trimmed.lastIndexOf(".")) {
      // 1.234,56 -> 1234.56
      normalized = trimmed.replace(/\./g, "").replace(",", ".");
    } else {
      // 1,234.56 -> 1234.56
      normalized = trimmed.replace(/,/g, "");
    }
  } else if (hasComma) {
    if (trimmed.indexOf(",") !== trimmed.lastIndexOf(",")) return null;
    normalized = trimmed.replace(",", ".");
  } else if (hasDot) {
    if (trimmed.indexOf(".") !== trimmed.lastIndexOf(".")) return null;
    normalized = trimmed;
  } else {
    normalized = trimmed;
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  return toString(dec(normalized));
}

// Genera objetivos iguales a la distribución actual, ajustando 0,01 % en la
// clase principal si el redondeo de las participaciones no cierra exacto en 100.
export function buildCurrentTargets(byAssetClass: readonly AssetClassBreakdown[]): Record<string, string> {
  const targets: Record<string, string> = {};
  const populated = byAssetClass.filter((item) => item.sharePercent !== null && dec(item.value).units > BIG_ZERO);
  if (populated.length === 0) return targets;

  let sum = ZERO;
  for (const item of populated) {
    const share = dec(item.sharePercent!);
    targets[item.assetClass] = toFixed(share, 2);
    sum = add(sum, share);
  }

  const diff = sub(HUNDRED, sum);
  if (diff.units !== BIG_ZERO) {
    const first = populated[0]!.assetClass;
    const adjusted = add(dec(targets[first]!), diff);
    if (adjusted.units >= BIG_ZERO) {
      targets[first] = toFixed(adjusted, 2);
    }
  }

  return targets;
}

// Reparte 100 % en partes iguales entre las clases indicadas, sumando el resto
// de redondeo a la primera clase para cerrar exactamente en 100,00 %.
export function buildEqualTargets(classes: readonly string[]): Record<string, string> {
  const targets: Record<string, string> = {};
  if (classes.length === 0) return targets;

  const count = BigInt(classes.length);
  const baseBps = BIG_TEN_THOUSAND / count;
  const remainder = BIG_TEN_THOUSAND - baseBps * count;

  classes.forEach((assetClass, index) => {
    const bps = index === 0 ? baseBps + remainder : baseBps;
    targets[assetClass] = toFixed({ units: bps, scale: 2 }, 2);
  });

  return targets;
}

// Aporte mínimo para alcanzar los objetivos solo comprando (sin vender nada).
// Cada clase con valor actual V y objetivo p% exige un total de V × 100 / p; el
// total necesario es el mayor de esos (o el actual), y el aporte la diferencia.
// Una clase con valor y objetivo 0 % no se puede alcanzar sin vender: null.
// Devuelve null también si los objetivos no suman 100 % o no son válidos.
export function requiredContribution(
  byAssetClass: readonly AssetClassBreakdown[],
  targets: Record<string, string>,
): string | null {
  let sum = ZERO;
  const parsed = new Map<string, Decimal>();
  for (const [assetClass, raw] of Object.entries(targets)) {
    const value = parseUserDecimal(raw);
    if (value === null) return null;
    parsed.set(assetClass, dec(value));
    sum = add(sum, dec(value));
  }
  if (compare(sum, HUNDRED) !== 0) return null;

  let total = ZERO;
  for (const row of byAssetClass) total = add(total, dec(row.value));

  let needed = total;
  for (const row of byAssetClass) {
    const value = dec(row.value);
    if (value.units <= BIG_ZERO) continue;
    const pct = parsed.get(row.assetClass) ?? ZERO;
    if (pct.units === BIG_ZERO) return null;
    const classNeeds = divide(mul(value, HUNDRED), pct, 2) ?? ZERO;
    if (compare(classNeeds, needed) > 0) needed = classNeeds;
  }
  const extra = sub(needed, total);
  return toFixed(extra.units > BIG_ZERO ? extra : ZERO, 2);
}

// Pasa un monto entre ARS y USD con el dólar MEP (pesos por dólar). null si no se puede.
export function convertCurrency(amount: string, from: string, to: string, rate: string | null): string | null {
  const [f, t] = [from.toUpperCase(), to.toUpperCase()];
  if (f === t) return amount;
  if (!rate || dec(rate).units === BIG_ZERO) return null;
  if (f === "USD" && t === "ARS") return toFixed(mul(dec(amount), dec(rate)), 2);
  if (f === "ARS" && t === "USD") return toFixed(divide(dec(amount), dec(rate), 8) ?? ZERO, 2);
  return null;
}

export function computeRebalance(input: {
  totalValue: string;
  byAssetClass: readonly AssetClassBreakdown[];
  positions: readonly Position[];
  targets: Record<string, string>;
  extraCash?: string;
}): RebalanceResult {
  const currentTotalDec = dec(input.totalValue);
  const parsedExtra = parseUserDecimal(input.extraCash ?? "");
  const extraCashDec = parsedExtra === null ? ZERO : dec(parsedExtra);
  const projectedTotalDec = add(currentTotalDec, extraCashDec);

  const byClassMap = new Map(input.byAssetClass.map((row) => [row.assetClass, row]));
  const positionsByClass = new Map<string, Position[]>();
  for (const pos of input.positions) {
    const list = positionsByClass.get(pos.assetClass) ?? [];
    list.push(pos);
    positionsByClass.set(pos.assetClass, list);
  }

  const orderedClasses: string[] = [...REBALANCE_CLASSES];
  for (const row of input.byAssetClass) {
    if (!orderedClasses.includes(row.assetClass)) orderedClasses.push(row.assetClass);
  }
  for (const key of Object.keys(input.targets)) {
    if (!orderedClasses.includes(key)) orderedClasses.push(key);
  }

  let parseError: string | null =
    parsedExtra === null ? "El aporte adicional debe ser un número válido mayor o igual a 0." : null;
  let targetSumDec = ZERO;
  const parsedTargets = new Map<string, Decimal>();

  for (const assetClass of orderedClasses) {
    const raw = input.targets[assetClass] ?? "";
    const parsed = parseUserDecimal(raw);
    if (parsed === null) {
      parseError ??= "Los porcentajes objetivo deben ser números válidos entre 0 y 100.";
      parsedTargets.set(assetClass, ZERO);
      continue;
    }
    const pct = dec(parsed);
    if (compare(pct, HUNDRED) > 0) {
      parseError ??= "Cada porcentaje objetivo debe ser menor o igual a 100 %.";
    }
    parsedTargets.set(assetClass, pct);
    targetSumDec = add(targetSumDec, pct);
  }

  const remainingDec = sub(HUNDRED, targetSumDec);
  const sumIsExact = remainingDec.units === BIG_ZERO;
  const hasCapital = projectedTotalDec.units > BIG_ZERO;
  const valid = parseError === null && sumIsExact && hasCapital;

  const currentPctByClass = new Map<string, Decimal>();
  for (const assetClass of orderedClasses) {
    const existing = byClassMap.get(assetClass);
    const currentValDec = existing ? dec(existing.value) : ZERO;
    const currentPctDec =
      existing?.sharePercent != null
        ? dec(existing.sharePercent)
        : currentTotalDec.units > BIG_ZERO
          ? (divide(mul(currentValDec, HUNDRED), currentTotalDec, 2) ?? ZERO)
          : ZERO;
    currentPctByClass.set(assetClass, currentPctDec);
  }

  // Si los objetivos coinciden con la distribución actual y no hay aporte nuevo,
  // evita sugerir operaciones fantasma por redondeo de centavos.
  const currentTargets = buildCurrentTargets(input.byAssetClass);
  const matchesCurrent =
    extraCashDec.units === BIG_ZERO &&
    orderedClasses.every((assetClass) => {
      const target = parsedTargets.get(assetClass) ?? ZERO;
      const currentTarget = currentTargets[assetClass] ? dec(currentTargets[assetClass]!) : ZERO;
      return compare(target, currentTarget) === 0;
    });

  // Calcula montos objetivo por clase (redondeados a centavos) y reconcilia el
  // resto de redondeo en la clase con mayor objetivo para cerrar exacto.
  const targetValues = new Map<string, Decimal>();
  if (valid) {
    if (matchesCurrent) {
      for (const assetClass of orderedClasses) {
        const existing = byClassMap.get(assetClass);
        targetValues.set(assetClass, existing ? dec(existing.value) : ZERO);
      }
    } else {
      let targetValueSum = ZERO;
      let largestClass: string | null = null;
      let largestTarget = ZERO;

      for (const assetClass of orderedClasses) {
        const targetPct = parsedTargets.get(assetClass) ?? ZERO;
        const targetVal = divide(mul(projectedTotalDec, targetPct), HUNDRED, 2) ?? ZERO;
        targetValues.set(assetClass, targetVal);
        targetValueSum = add(targetValueSum, targetVal);
        if (targetPct.units > BIG_ZERO && (largestClass === null || compare(targetPct, largestTarget) > 0)) {
          largestClass = assetClass;
          largestTarget = targetPct;
        }
      }

      const projectedRounded = divide(projectedTotalDec, dec(1), 2) ?? ZERO;
      const roundingDiff = sub(projectedRounded, targetValueSum);
      if (largestClass !== null && roundingDiff.units !== BIG_ZERO) {
        targetValues.set(largestClass, add(targetValues.get(largestClass)!, roundingDiff));
      }
    }
  }

  let totalBuyDec = ZERO;
  let totalSellDec = ZERO;

  const rows: RebalanceRow[] = orderedClasses.map((assetClass) => {
    const existing = byClassMap.get(assetClass);
    const currentValDec = existing ? dec(existing.value) : ZERO;
    const currentPctDec = currentPctByClass.get(assetClass) ?? ZERO;
    const targetPctDec = parsedTargets.get(assetClass) ?? ZERO;
    const classPositions = positionsByClass.get(assetClass) ?? [];

    if (!valid) {
      return {
        assetClass,
        lots: existing?.lots ?? 0,
        currentValue: toFixed(currentValDec, 2),
        currentPercent: toFixed(currentPctDec, 2),
        targetPercent: toFixed(targetPctDec, 2),
        targetValue: null,
        deltaValue: null,
        diffPercent: null,
        action: null,
        amount: null,
        positions: classPositions,
        estimatedUnits: null,
      };
    }

    const targetValDec = targetValues.get(assetClass) ?? ZERO;
    const deltaRounded = divide(sub(targetValDec, currentValDec), dec(1), 2) ?? ZERO;
    const diffPctDec = sub(targetPctDec, currentPctDec);

    let action: RebalanceAction = "hold";
    let amountDec = ZERO;
    if (deltaRounded.units > BIG_ZERO) {
      action = "buy";
      amountDec = deltaRounded;
      totalBuyDec = add(totalBuyDec, amountDec);
    } else if (deltaRounded.units < BIG_ZERO) {
      action = "sell";
      amountDec = abs(deltaRounded);
      totalSellDec = add(totalSellDec, amountDec);
    }

    // Si hay exactamente una posición con precio conocido en la clase, calcula
    // las unidades estimadas a comprar o vender como referencia concreta.
    let estimatedUnits: string | null = null;
    if (action !== "hold" && classPositions.length === 1 && classPositions[0]!.price !== null) {
      const unitPrice = dec(classPositions[0]!.price);
      const units = divide(amountDec, unitPrice, 6);
      if (units !== null && units.units > BIG_ZERO) {
        estimatedUnits = toString(units);
      }
    }

    return {
      assetClass,
      lots: existing?.lots ?? 0,
      currentValue: toFixed(currentValDec, 2),
      currentPercent: toFixed(currentPctDec, 2),
      targetPercent: toFixed(targetPctDec, 2),
      targetValue: toFixed(targetValDec, 2),
      deltaValue: toFixed(deltaRounded, 2),
      diffPercent: toFixed(diffPctDec, 2),
      action,
      amount: toFixed(amountDec, 2),
      positions: classPositions,
      estimatedUnits,
    };
  });

  // Operaciones concretas: primero ventas (liberan capital) y luego compras,
  // ordenadas de mayor a menor monto.
  const operations = rows
    .filter((row) => row.action === "sell" || row.action === "buy")
    .sort((a, b) => {
      if (a.action !== b.action) return a.action === "sell" ? -1 : 1;
      return compare(dec(b.amount ?? "0"), dec(a.amount ?? "0")) || a.assetClass.localeCompare(b.assetClass);
    });

  let error = parseError;
  if (!error && !hasCapital) {
    error = "No hay patrimonio valuado ni aporte adicional para calcular el rebalanceo.";
  } else if (!error && !sumIsExact) {
    error =
      remainingDec.units > BIG_ZERO
        ? `Faltan ${toFixed(remainingDec, 2).replace(".", ",")} % para llegar al 100 %.`
        : `Sobran ${toFixed(abs(remainingDec), 2).replace(".", ",")} % (la suma debe dar exactamente 100 %).`;
  }

  return {
    valid,
    error,
    currentTotal: toFixed(currentTotalDec, 2),
    extraCash: toFixed(extraCashDec, 2),
    projectedTotal: toFixed(projectedTotalDec, 2),
    targetSum: toFixed(targetSumDec, 2),
    remainingPercent: toFixed(remainingDec, 2),
    totalBuy: toFixed(totalBuyDec, 2),
    totalSell: toFixed(totalSellDec, 2),
    rows,
    operations,
  };
}