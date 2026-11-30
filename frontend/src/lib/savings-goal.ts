// Motor determinístico de metas de ahorro y proyección sobre snapshots (issue #106).
//
// Función pura sin dependencias de React. Usa aritmética decimal exacta con
// BigInt sobre el patrimonio actual y las fotos guardadas (`Snapshot[]`),
// persistiendo la meta por portfolio en `localStorage`.

import type { Snapshot } from "./api";

interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

const BIG_ZERO = BigInt(0);
const BIG_ONE = BigInt(1);
const BIG_TWO = BigInt(2);
const BIG_TEN = BigInt(10);
const BIG_HUNDRED = BigInt(100);
const BIG_THIRTY = BigInt(30);
const MS_PER_DAY = 86_400_000;

const ZERO: Decimal = { units: BIG_ZERO, scale: 0 };
const HUNDRED: Decimal = { units: BIG_HUNDRED, scale: 0 };
const THIRTY: Decimal = { units: BIG_THIRTY, scale: 0 };
const DECIMAL_RE = /^([+-]?)(\d+)(?:\.(\d+))?$/;

export interface SavingsGoal {
  targetAmount: string;
  targetDate: string; // YYYY-MM-DD
  updatedAt: string;
}

export type GoalPaceStatus =
  | "achieved"
  | "on_track"
  | "behind"
  | "negative_pace"
  | "no_snapshots"
  | "past_target";

export interface GoalProgressResult {
  valid: boolean;
  error: string | null;
  currentValue: string;
  targetValue: string;
  remainingValue: string; // >= 0 cuando falta; "0.00" si ya se alcanzó
  progressPercent: string; // "0.00" a "100.00" (sin tope visual aquí; el UI topa barra)
  rawProgressPercent: string;
  daysRemaining: number | null;
  requiredPerMonth: string | null;
  pacePerDay: string | null;
  pacePerMonth: string | null;
  projectedValueAtTarget: string | null;
  estimatedCompletionDate: string | null; // YYYY-MM-DD
  status: GoalPaceStatus;
  snapshotCount: number;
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

export function parseGoalAmount(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[^0-9.,]/.test(trimmed)) return null;

  const hasComma = trimmed.includes(",");
  const hasDot = trimmed.includes(".");
  let normalized: string;

  if (hasComma && hasDot) {
    normalized =
      trimmed.lastIndexOf(",") > trimmed.lastIndexOf(".")
        ? trimmed.replace(/\./g, "").replace(",", ".")
        : trimmed.replace(/,/g, "");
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
  const parsed = dec(normalized);
  if (parsed.units <= BIG_ZERO) return null;
  return toString(parsed);
}

function storageKey(portfolioId: string): string {
  return `stonksview.savings-goal.v1:${portfolioId}`;
}

export function loadSavingsGoal(portfolioId: string): SavingsGoal | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(portfolioId));
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<SavingsGoal>;
    if (!data.targetAmount || !data.targetDate) return null;
    if (!parseGoalAmount(data.targetAmount)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.targetDate)) return null;
    return {
      targetAmount: data.targetAmount,
      targetDate: data.targetDate,
      updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveSavingsGoal(portfolioId: string, goal: SavingsGoal): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(storageKey(portfolioId), JSON.stringify(goal));
}

export function clearSavingsGoal(portfolioId: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(storageKey(portfolioId));
}

function startOfUtcDayMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function addDaysToIso(baseDate: Date, days: number): string {
  const ms = startOfUtcDayMs(baseDate) + days * MS_PER_DAY;
  return new Date(ms).toISOString().slice(0, 10);
}

export function computeGoalProgress(input: {
  currentTotal: string;
  goal: SavingsGoal;
  snapshots: readonly Snapshot[];
  now?: Date;
}): GoalProgressResult {
  const nowDate = input.now ?? new Date();
  const currentDec = dec(input.currentTotal);
  const parsedAmount = parseGoalAmount(input.goal.targetAmount);

  if (!parsedAmount) {
    return {
      valid: false,
      error: "El monto objetivo debe ser mayor a 0.",
      currentValue: toFixed(currentDec, 2),
      targetValue: "0.00",
      remainingValue: "0.00",
      progressPercent: "0.00",
      rawProgressPercent: "0.00",
      daysRemaining: null,
      requiredPerMonth: null,
      pacePerDay: null,
      pacePerMonth: null,
      projectedValueAtTarget: null,
      estimatedCompletionDate: null,
      status: "no_snapshots",
      snapshotCount: input.snapshots.length,
    };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.goal.targetDate)) {
    return {
      valid: false,
      error: "Ingresá una fecha objetivo válida (AAAA-MM-DD).",
      currentValue: toFixed(currentDec, 2),
      targetValue: toFixed(dec(parsedAmount), 2),
      remainingValue: "0.00",
      progressPercent: "0.00",
      rawProgressPercent: "0.00",
      daysRemaining: null,
      requiredPerMonth: null,
      pacePerDay: null,
      pacePerMonth: null,
      projectedValueAtTarget: null,
      estimatedCompletionDate: null,
      status: "no_snapshots",
      snapshotCount: input.snapshots.length,
    };
  }

  const targetDec = dec(parsedAmount);
  const rawPct = divide(mul(currentDec, HUNDRED), targetDec, 2) ?? ZERO;
  const clampedPct = compare(rawPct, HUNDRED) > 0 ? HUNDRED : compare(rawPct, ZERO) < 0 ? ZERO : rawPct;

  const diffToTarget = sub(targetDec, currentDec);
  const achieved = compare(diffToTarget, ZERO) <= 0;
  const remainingDec = achieved ? ZERO : diffToTarget;

  const targetMs = Date.parse(`${input.goal.targetDate}T00:00:00.000Z`);
  const todayMs = startOfUtcDayMs(nowDate);
  const daysRemaining = Math.max(0, Math.round((targetMs - todayMs) / MS_PER_DAY));
  const isPastTarget = targetMs < todayMs;

  let requiredPerMonth: string | null = null;
  if (!achieved && daysRemaining > 0) {
    const reqMonthDec = divide(mul(remainingDec, THIRTY), dec(daysRemaining), 2) ?? ZERO;
    requiredPerMonth = toFixed(reqMonthDec, 2);
  }

  // Ordenamos snapshots de más antiguo a más reciente.
  const sorted = [...input.snapshots].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  let pacePerDayDec: Decimal | null = null;
  let pacePerMonth: string | null = null;
  let projectedValueAtTarget: string | null = null;
  let estimatedCompletionDate: string | null = null;

  if (sorted.length >= 2) {
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const elapsedMs = Date.parse(last.createdAt) - Date.parse(first.createdAt);

    // Exigir al menos 24 horas reales entre la primera y la última foto para
    // evitar extrapolaciones irreales por snapshots tomados el mismo día.
    if (elapsedMs >= MS_PER_DAY) {
      const elapsedDays = Math.max(1, Math.round(elapsedMs / MS_PER_DAY));
      const deltaSnap = sub(dec(last.totalValue), dec(first.totalValue));
      const perDay = divide(deltaSnap, dec(elapsedDays), 4) ?? ZERO;

      pacePerDayDec = perDay;
      pacePerMonth = toFixed(mul(perDay, THIRTY), 2);

      const projectedDec = add(currentDec, mul(perDay, dec(daysRemaining)));
      projectedValueAtTarget = toFixed(projectedDec, 2);

      if (achieved) {
        estimatedCompletionDate = input.goal.targetDate;
      } else if (perDay.units > BIG_ZERO) {
        const daysNeededDec = divide(remainingDec, perDay, 0) ?? ZERO;
        const daysNeeded = Number(daysNeededDec.units);
        if (Number.isFinite(daysNeeded) && daysNeeded >= 0 && daysNeeded <= 36_500) {
          estimatedCompletionDate = addDaysToIso(nowDate, daysNeeded);
        }
      }
    }
  }

  let status: GoalPaceStatus = "no_snapshots";
  if (achieved) {
    status = "achieved";
  } else if (isPastTarget) {
    status = "past_target";
  } else if (!pacePerDayDec || pacePerDayDec.units === BIG_ZERO) {
    status = "no_snapshots";
  } else if (pacePerDayDec.units < BIG_ZERO) {
    status = "negative_pace";
  } else if (projectedValueAtTarget && compare(dec(projectedValueAtTarget), targetDec) >= 0) {
    status = "on_track";
  } else {
    status = "behind";
  }

  return {
    valid: true,
    error: null,
    currentValue: toFixed(currentDec, 2),
    targetValue: toFixed(targetDec, 2),
    remainingValue: toFixed(remainingDec, 2),
    progressPercent: toFixed(clampedPct, 2),
    rawProgressPercent: toFixed(rawPct, 2),
    daysRemaining,
    requiredPerMonth,
    pacePerDay: pacePerDayDec ? toFixed(pacePerDayDec, 2) : null,
    pacePerMonth,
    projectedValueAtTarget,
    estimatedCompletionDate,
    status,
    snapshotCount: sorted.length,
  };
}
