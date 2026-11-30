// Cuánto falta para que se cumpla una alerta de precio (tarea 5.8, issue
// #89). Puro, sin React. Solo para mostrar: el chequeo real lo hace la
// Lambda CheckAlerts contra price_cache.

export interface AlertDistance {
  // Variación que tiene que tener el precio actual para llegar al objetivo,
  // en porcentaje y siempre positiva ("falta subir 3,2 %").
  percent: number;
  // Si con el precio actual la condición ya se cumple.
  reached: boolean;
  // 0 a 1: qué tan cerca está, para dibujar la barra.
  progress: number;
}

// Hasta un 25 % de distancia la barra se va llenando; más lejos, casi vacía.
const SCALE = 25;

export function alertDistance(condition: "above" | "below", current: number, target: number): AlertDistance | null {
  if (!Number.isFinite(current) || !Number.isFinite(target) || current <= 0) return null;
  const reached = condition === "above" ? current >= target : current <= target;
  const percent = reached ? 0 : (Math.abs(target - current) / current) * 100;
  return { percent, reached, progress: reached ? 1 : Math.max(0.02, 1 - Math.min(percent, SCALE) / SCALE) };
}

// Activas y pausadas arriba; las disparadas aparte, de la más reciente a la
// más vieja.
export function splitAlerts<T extends { active: boolean; triggeredAt: string | null; createdAt: string }>(alerts: T[]) {
  const triggered = alerts
    .filter((a) => !a.active && a.triggeredAt !== null)
    .sort((a, b) => b.triggeredAt!.localeCompare(a.triggeredAt!));
  const pending = alerts
    .filter((a) => a.active || a.triggeredAt === null)
    .sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt.localeCompare(a.createdAt));
  return { pending, triggered };
}
