"use client";

// Dashboard consolidado (tarea 3.3): patrimonio total y composición por sede y
// por clase de activo, con las métricas que calcula el backend
// (GET /portfolios/{id}/metrics). Acá no se calcula nada: solo se muestra.

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, type Dashboard as DashboardData, type Portfolio } from "@/lib/api";
import { assetClassLabel, CURRENCY_OPTIONS, dateTime, money, percent, signedMoney, sourceTypeLabel } from "@/lib/format";
import { ErrorBox, Status } from "@/components/feedback";
import { useAuth } from "@/lib/auth";
import { CompositionDonut, TopMovers } from "@/components/composition";
import { InsightCard } from "@/components/insight-card";
import { PortfolioChat } from "@/components/portfolio-chat";
import { NetWorthChart } from "@/components/net-worth-chart";
import { EmptyState, GettingStarted } from "@/components/onboarding";
import { errorMessage, useLoad } from "@/lib/use-load";
import { SavingsGoalSection } from "@/components/savings-goal";

export function Dashboard() {
  const [portfolios, setPortfolios, reloadPortfolios] = useLoad(api.listPortfolios, []);
  const [chosen, setChosen] = useState<string | null>(null);

  if (portfolios.state === "loading") return <Status variant="dashboard">Cargando portfolios…</Status>;
  if (portfolios.state === "error") return <ErrorBox message={portfolios.message} onRetry={reloadPortfolios} />;

  // El elegido, o el primero si todavía no se eligió ninguno.
  const selected = chosen ?? portfolios.data[0]?.id ?? null;
  const setSelected = setChosen;
  if (portfolios.data.length === 0) {
    return (
      <CreatePortfolio
        onCreated={(p) => {
          setPortfolios({ state: "ready", data: [p] });
          setSelected(p.id);
        }}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      {portfolios.data.length > 1 && (
        <label className="mb-6 flex items-center gap-3 text-sm">
          <span className="text-neutral-500">Portfolio</span>
          <select
            value={selected ?? ""}
            onChange={(e) => setSelected(e.target.value)}
            className="rounded-full border border-neutral-300 bg-transparent px-4 py-1.5 font-medium dark:border-neutral-700"
          >
            {portfolios.data.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && <PortfolioMetrics key={selected} portfolioId={selected} />}
    </div>
  );
}

function PortfolioMetrics({ portfolioId }: { portfolioId: string }) {
  const [dashboard, , reload] = useLoad<DashboardData>(() => api.dashboard(portfolioId), [portfolioId]);

  if (dashboard.state === "loading") return <Status variant="dashboard">Calculando métricas…</Status>;
  if (dashboard.state === "error") return <ErrorBox message={dashboard.message} onRetry={reload} />;

  const { portfolio, metrics, pricesAsOf, fx, alternate } = dashboard.data;
  const currency = portfolio.baseCurrency;
  if (metrics.valuedLots === 0 && metrics.unpricedHoldings.length === 0) return <EmptyPortfolio name={portfolio.name} />;
  const gain = metrics.unrealizedGain;
  const { income, totalReturn } = dashboard.data;
  const gainSign = Number(gain.value) > 0 ? "▲" : Number(gain.value) < 0 ? "▼" : "";
  const concentrated = [
    ...metrics.concentration.sourcesOverThreshold.map((s) => `la sede ${s.sourceName} (${percent(s.sharePercent)})`),
    ...metrics.concentration.symbolsOverThreshold.map((s) => `${s.symbol} (${percent(s.sharePercent)})`),
  ];

  return (
    <section aria-labelledby="dashboard-title">
      <div>
        <Welcome />
        <h1 id="dashboard-title" className="text-2xl font-bold">
          {portfolio.name}
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          {pricesAsOf ? `Precios al ${dateTime(pricesAsOf)}` : "Sin precios cargados"}
        </p>
      </div>

      {/* Accesos rápidos en pastillas. En el celular se desplazan de costado. */}
      <nav aria-label="Accesos rápidos" className="-mx-4 mt-5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
        <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
          {QUICK_LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="inline-flex items-center rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-800 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className={`mt-6 grid gap-4 ${totalReturn ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <StatTile
          label="Patrimonio total"
          value={money(metrics.totalValue, currency)}
          detail={
            alternate && fx
              ? `≈ ${money(alternate.totalValue, alternate.currency)} · dólar MEP ${money(fx.rate, "ARS")} · ${metrics.valuedLots} lotes valuados`
              : `${metrics.valuedLots} lotes valuados`
          }
        />
        <StatTile
          label="Ganancia no realizada"
          value={`${gainSign} ${signedMoney(gain.value, currency)}`.trim()}
          detail={`${percent(gain.percent, true)} sobre un costo de ${money(gain.costBasis, currency)}`}
        />
        {totalReturn && income && (
          <StatTile
            href="/cobros/"
            label="Rendimiento total"
            value={signedMoney(totalReturn.value, currency)}
            detail={`${percent(totalReturn.percent, true)} · incluye ${money(income.total, currency)} de dividendos y cobros`}
          />
        )}
      </div>

      <GettingStarted portfolioId={portfolio.id} hasHoldings={metrics.positions.length > 0} />

      <NetWorthChart portfolioId={portfolio.id} currency={currency} />

      {metrics.unpricedHoldings.length > 0 && (
        <Notice icon="ⓘ" title={`${metrics.unpricedHoldings.length} tenencias sin precio`}>
          No entran en el total hasta que haya un precio en {currency}:{" "}
          {[...new Set(metrics.unpricedHoldings.map((h) => h.symbol))].join(", ")}.
        </Notice>
      )}
      {gain.lotsWithoutCostBasis > 0 && (
        <Notice icon="ⓘ" title={`${gain.lotsWithoutCostBasis} lotes sin costo base`}>
          Suman al patrimonio pero no a la ganancia no realizada.
        </Notice>
      )}
      {concentrated.length > 0 && (
        <Notice icon="⚠" title="Concentración de riesgo">
          Más del {metrics.concentration.thresholdPercent} % del patrimonio está en {concentrated.join(" y en ")}.
        </Notice>
      )}

      <InsightCard portfolioId={portfolio.id} />
      <PortfolioChat portfolioId={portfolio.id} />

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <CompositionDonut
          title="Por clase de activo"
          slices={metrics.byAssetClass.map((a) => ({
            key: a.assetClass,
            label: assetClassLabel(a.assetClass),
            hint: `${a.lots} ${a.lots === 1 ? "lote" : "lotes"}`,
            value: a.value,
            share: a.sharePercent,
            href: `/tenencias/?clase=${encodeURIComponent(a.assetClass)}`,
          }))}
          currency={currency}
        />
        <CompositionDonut
          title="Por sede"
          slices={metrics.bySource.map((s) => ({
            key: s.sourceName,
            label: s.sourceName,
            hint: sourceTypeLabel(s.sourceType),
            value: s.value,
            share: s.sharePercent,
            href: `/tenencias/?sede=${encodeURIComponent(s.sourceName)}`,
          }))}
          currency={currency}
        />
        <TopMovers currency={currency} />
      </div>
      <CounterpartyRiskSection
        bySourceType={metrics.bySourceType}
        custody={metrics.custody}
        sourcesOverThreshold={metrics.concentration.sourcesOverThreshold}
        thresholdPercent={metrics.concentration.thresholdPercent}
        currency={currency}
      />
      <SavingsGoalSection portfolioId={portfolio.id} currentTotal={metrics.totalValue} currency={currency} />
    </section>
  );
}

// Estado vacío (P2 de la spec): todavía no hay ninguna tenencia cargada.
function EmptyPortfolio({ name }: { name: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold">{name}</h1>
      <EmptyState
        title="Todavía no cargaste tenencias"
        actions={[
          { href: "/tenencias/nueva/", label: "Cargar a mano", primary: true },
          { href: "/tenencias/importar/", label: "Importar un CSV" },
          { href: "/mercado/", label: "Explorar el mercado" },
        ]}
      >
        Sumá lo que tenés en cada exchange, wallet, broker o banco y acá vas a ver tu patrimonio consolidado, su
        evolución y alertas de concentración.
      </EmptyState>
    </>
  );
}

// Nombre para el saludo: el del perfil si existe; si no, la parte del email
// antes de la @, con la primera letra en mayúscula.
function displayName(user: { email?: string; user_metadata?: Record<string, unknown> }): string | null {
  const meta = user.user_metadata ?? {};
  const fromMeta = [meta.full_name, meta.name, meta.display_name].find((v): v is string => typeof v === "string" && v.trim() !== "");
  if (fromMeta) return fromMeta.trim().split(/\s+/)[0]!;
  const local = user.email?.split("@")[0]?.split(/[._+-]/)[0];
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : null;
}

function Welcome() {
  const { auth } = useAuth();
  if (auth.status !== "signed-in") return null;
  const name = displayName(auth.session.user);
  return <p className="mb-1 text-base font-medium text-neutral-500">{name ? `¡Bienvenido, ${name}!` : "¡Bienvenido!"}</p>;
}

const QUICK_LINKS = [
  { href: "/tenencias/", label: "Tenencias" },
  { href: "/rebalanceo/", label: "Rebalancear" },
  { href: "/simulacion/", label: "Simular" },
  { href: "/cobros/", label: "Cobros" },
  { href: "/portfolios/", label: "Portfolios" },
  { href: "/cuenta/", label: "Mi cuenta" },
];

function StatTile({ label, value, detail, href }: { label: string; value: string; detail: string; href?: string }) {
  const body = (
    <>
      <p className="text-sm font-medium text-neutral-500">{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums sm:text-[2rem]">{value}</p>
      <p className="mt-2 text-xs text-neutral-500">{detail}</p>
    </>
  );
  if (href) {
    return (
      <Link href={href} className="block rounded-lg border border-neutral-200 p-6 dark:border-neutral-800">
        {body}
      </Link>
    );
  }
  return <div className="rounded-lg border border-neutral-200 p-6 dark:border-neutral-800">{body}</div>;
}
function Notice({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div role="note" className="mt-4 flex gap-3 rounded-md border border-neutral-200 px-4 py-3 text-sm dark:border-neutral-800">
      <span aria-hidden className="text-neutral-500">
        {icon}
      </span>
      <p>
        <strong className="font-semibold">{title}.</strong> <span className="text-neutral-500">{children}</span>
      </p>
    </div>
  );
}

const COUNTERPARTY_LABELS: Record<string, { label: string; custody: string }> = {
  exchange: { label: "Exchanges", custody: "Custodia de terceros" },
  wallet: { label: "Wallets propias", custody: "Autocustodia" },
  broker: { label: "Brokers", custody: "Custodia de terceros" },
  other: { label: "Otras sedes", custody: "Custodia de terceros" },
};

function CounterpartyRiskSection({
  bySourceType,
  custody,
  sourcesOverThreshold,
  thresholdPercent,
  currency,
}: {
  bySourceType: DashboardData["metrics"]["bySourceType"];
  custody: DashboardData["metrics"]["custody"];
  sourcesOverThreshold: DashboardData["metrics"]["concentration"]["sourcesOverThreshold"];
  thresholdPercent: number;
  currency: string;
}) {
  return (
    <section
      aria-labelledby="counterparty-title"
      className="mt-8 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="counterparty-title" className="text-sm font-semibold">
            Riesgo de contraparte
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            Exposición del patrimonio por tipo de sede: custodia en plataformas de terceros frente a wallets propias.
          </p>
        </div>
        {sourcesOverThreshold.length > 0 && (
          <Link
            href="/tenencias/"
            className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Revisar tenencias
          </Link>
        )}
      </div>

      {bySourceType.length === 0 ? (
        <p className="mt-4 text-sm text-neutral-500">Todavía no hay tenencias valuadas.</p>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">Custodia de terceros (exchanges, brokers y otras)</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                {money(custody.thirdParty.value, currency)}{" "}
                <span className="text-sm font-normal text-neutral-500">· {percent(custody.thirdParty.sharePercent)}</span>
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {custody.thirdParty.sources} {custody.thirdParty.sources === 1 ? "sede" : "sedes"}
              </p>
            </div>
            <div className="rounded-md border border-neutral-200 px-4 py-3 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">Autocustodia (wallets propias)</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                {money(custody.selfCustody.value, currency)}{" "}
                <span className="text-sm font-normal text-neutral-500">· {percent(custody.selfCustody.sharePercent)}</span>
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {custody.selfCustody.sources} {custody.selfCustody.sources === 1 ? "wallet" : "wallets"}
              </p>
            </div>
          </div>

          <ul className="mt-5 space-y-3">
            {bySourceType.map((row) => {
              const meta = COUNTERPARTY_LABELS[row.sourceType] ?? {
                label: sourceTypeLabel(row.sourceType),
                custody: "Custodia de terceros",
              };
              const isSelf = row.sourceType === "wallet";
              const hint = `${meta.custody} · ${row.sources} ${row.sources === 1 ? "sede" : "sedes"}`;

              return (
                <li
                  key={row.sourceType}
                  title={`${meta.label}: ${money(row.value, currency)} (${percent(row.sharePercent)})`}
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span>
                      {meta.label} <span className="text-xs text-neutral-500">{hint}</span>
                    </span>
                    <span className="tabular-nums">
                      {money(row.value, currency)} <span className="text-neutral-500">· {percent(row.sharePercent)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-neutral-100 dark:bg-neutral-800" aria-hidden>
                    <div
                      className={`h-2 rounded-full ${
                        isSelf ? "bg-emerald-600 dark:bg-emerald-500" : "bg-[#3f6f9f] dark:bg-[#5b8bbb]"
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, Number(row.sharePercent ?? 0)))}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          {sourcesOverThreshold.length > 0 && (
            <div
              role="note"
              className="mt-4 flex gap-3 rounded-md border border-neutral-200 px-4 py-3 text-sm dark:border-neutral-800"
            >
              <span aria-hidden className="text-neutral-500">
                ⚠
              </span>
              <p className="text-neutral-500">
                <strong className="font-semibold text-foreground">Alta concentración en una sede.</strong>{" "}
                {sourcesOverThreshold
                  .map(
                    (s) =>
                      `${s.sourceName} (${sourceTypeLabel(s.sourceType)}) concentra el ${percent(s.sharePercent)} del patrimonio`,
                  )
                  .join(" y ")}{" "}
                (supera el umbral del {thresholdPercent} %). Considerá distribuir tus tenencias o mover parte a una
                wallet propia.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function CreatePortfolio({ onCreated }: { onCreated: (p: Portfolio) => void }) {
  const [name, setName] = useState("Principal");
  const [currency, setCurrency] = useState("USD");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return setError("Poné un nombre.");
    setPending(true);
    setError(null);
    try {
      onCreated(await api.createPortfolio(name.trim(), currency));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-sm px-6">
      <h1 className="text-2xl font-bold">Creá tu primer portfolio</h1>
      <p className="mt-1 text-sm text-neutral-500">Agrupa tus tenencias de todas las sedes.</p>
      <form onSubmit={submit} className="mt-6 flex gap-2">
        <label htmlFor="portfolio-name" className="sr-only">
          Nombre del portfolio
        </label>
        <input
          id="portfolio-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm dark:border-neutral-700"
        />
        <label htmlFor="portfolio-currency" className="sr-only">
          Moneda base
        </label>
        <select
          id="portfolio-currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          title="Moneda base"
          className="rounded-md border border-neutral-300 bg-transparent px-2 py-2 text-sm dark:border-neutral-700"
        >
          {CURRENCY_OPTIONS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? "Creando…" : "Crear"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
