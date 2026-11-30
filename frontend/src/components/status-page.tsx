"use client";

// Página pública de estado (issue #101): sin login, muestra si responden la
// API y la base, cuánto tarda la API desde el navegador y qué versión del
// frontend está desplegada. Pensada para la defensa: muestra la
// infraestructura funcionando en vivo.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Logo } from "@/components/icons";
import { dateTime } from "@/lib/format";

const REFRESH_MS = 30_000;
const HISTORY = 20;
const REPO = "https://github.com/valentintorres-arg/StonksView-DesarrolloCloud2026";

type State = "ok" | "degraded" | "down" | "checking";

interface Check {
  at: string;
  latencyMs: number | null;
  api: State;
  database: State;
}

async function probe(): Promise<Check> {
  const at = new Date().toISOString();
  const base = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");
  const start = performance.now();
  try {
    const response = await fetch(`${base}/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const latencyMs = Math.round(performance.now() - start);
    const body = (await response.json().catch(() => null)) as { checks?: { database?: string } } | null;
    const database: State = body?.checks?.database === "ok" ? "ok" : "down";
    // 503 = la API responde pero la base no.
    return { at, latencyMs, api: response.ok || response.status === 503 ? (latencyMs > 2000 ? "degraded" : "ok") : "down", database };
  } catch {
    return { at, latencyMs: null, api: "down", database: "checking" };
  }
}

export function StatusPage() {
  const [checks, setChecks] = useState<Check[]>([]);

  useEffect(() => {
    let alive = true;
    const run = () => void probe().then((c) => alive && setChecks((prev) => [...prev, c].slice(-HISTORY)));
    run();
    const id = setInterval(run, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const last = checks.at(-1);
  const sha = process.env.NEXT_PUBLIC_COMMIT_SHA;
  const builtAt = process.env.NEXT_PUBLIC_BUILD_TIME;
  const overall: State = !last ? "checking" : last.api === "down" || last.database === "down" ? "down" : last.api;
  const latencies = checks.flatMap((c) => (c.latencyMs === null ? [] : [c.latencyMs]));
  const avg = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;

  const components: Array<{ name: string; detail: string; state: State }> = [
    { name: "Frontend", detail: "Next.js estático en S3 + CloudFront", state: "ok" },
    { name: "API", detail: "API Gateway (HTTP API) + AWS Lambda", state: last?.api ?? "checking" },
    { name: "Base de datos", detail: "Supabase Postgres con RLS", state: last?.database ?? "checking" },
  ];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <div className="flex items-center justify-between">
        <Link href="/" aria-label="Ir a StonksView">
          <Logo className="text-base" />
        </Link>
        <Link href="/login/" className="text-sm text-neutral-500 hover:underline">
          Ingresar
        </Link>
      </div>

      <h1 className="mt-8 text-2xl font-bold">Estado del servicio</h1>
      <div className={`mt-4 flex items-center gap-3 rounded-lg border p-4 ${BANNER[overall]}`} role="status" aria-live="polite">
        <Dot state={overall} />
        <p className="font-medium">{SUMMARY[overall]}</p>
      </div>

      <ul className="mt-6 divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
        {components.map((c) => (
          <li key={c.name} className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="font-medium">{c.name}</p>
              <p className="text-xs text-neutral-500">{c.detail}</p>
            </div>
            <span className="inline-flex items-center gap-2 text-sm">
              <Dot state={c.state} />
              {LABEL[c.state]}
            </span>
          </li>
        ))}
      </ul>

      <section className="mt-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Latencia de la API desde tu navegador</h2>
          <p className="text-xs text-neutral-500">
            Último: {last?.latencyMs != null ? `${last.latencyMs} ms` : "—"} · promedio: {avg !== null ? `${avg} ms` : "—"} · se
            mide cada 30 s
          </p>
        </div>
        <div className="mt-3 flex h-16 items-end gap-1" aria-hidden>
          {checks.map((c) => (
            <div
              key={c.at}
              title={`${dateTime(c.at)}: ${c.latencyMs ?? "sin respuesta"} ms`}
              className={`w-[4.5%] rounded-sm ${c.latencyMs === null ? "bg-red-500" : c.latencyMs > 2000 ? "bg-neutral-400" : "bg-emerald-600"}`}
              style={{ height: `${c.latencyMs === null ? 100 : Math.max(6, Math.min(100, (c.latencyMs / 1500) * 100))}%` }}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          La primera medición puede tardar más: es el arranque en frío de la Lambda.
        </p>
      </section>

      <section className="mt-6 rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">
        <h2 className="text-sm font-semibold">Último despliegue</h2>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-neutral-500">Versión</dt>
            <dd>
              {sha ? (
                <a href={`${REPO}/commit/${sha}`} target="_blank" rel="noreferrer" className="font-mono text-emerald-700 hover:underline dark:text-emerald-400">
                  {sha.slice(0, 7)}
                </a>
              ) : (
                <span className="text-neutral-500">local</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500">Fecha</dt>
            <dd>{builtAt ? dateTime(builtAt) : <span className="text-neutral-500">—</span>}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-neutral-500">
          Cada merge a main se despliega solo con GitHub Actions (SAM para el backend, S3 + CloudFront para el frontend).
        </p>
      </section>
    </main>
  );
}

const LABEL: Record<State, string> = { ok: "Operativo", degraded: "Lento", down: "Sin respuesta", checking: "Verificando…" };
const SUMMARY: Record<State, string> = {
  ok: "Todos los sistemas funcionan con normalidad.",
  degraded: "La API responde, pero más lento de lo normal.",
  down: "Hay un problema: algún componente no responde.",
  checking: "Verificando el estado…",
};
const BANNER: Record<State, string> = {
  ok: "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30",
  degraded: "border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900",
  down: "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30",
  checking: "border-neutral-200 dark:border-neutral-800",
};

function Dot({ state }: { state: State }) {
  const color = { ok: "bg-emerald-500", degraded: "bg-neutral-400", down: "bg-red-500", checking: "bg-neutral-300 animate-pulse" }[state];
  return <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${color}`} />;
}
