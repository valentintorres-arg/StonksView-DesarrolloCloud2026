"use client";

// Pantalla de tenencias (P4 de la spec funcional): todas las posiciones del
// portfolio, agrupadas por símbolo y clase, con sus lotes al expandir. Los
// valores, el costo promedio y la ganancia los calcula el backend
// (GET /portfolios/{id}/metrics); acá solo se muestran y se filtran.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { assetHref } from "@/components/asset-detail";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Holding, type LotValuation, type Portfolio, type Position } from "@/lib/api";
import { ASSET_CLASS_OPTIONS, assetClassLabel, day, money, percent, quantity, signedMoney } from "@/lib/format";
import { knownSources, sourceKey } from "@/lib/holding-form";
import { extractTags, notesWithoutTags, tagCounts } from "@/lib/tags";
import {
  DEFAULT_SORT,
  holdingsCsv,
  matchesSearch,
  nextSort,
  sortPositions,
  type Sort,
  type SortKey,
} from "@/lib/holdings-table";
import { errorMessage, useLoad } from "@/lib/use-load";
import { PlusIcon } from "@/components/icons";

export function HoldingsScreen() {
  return (
    <div className="mx-auto w-full px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Tenencias</h1>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/tenencias/importar/"
            className="rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-800"
          >
            Importar CSV
          </Link>
          <Link
            href="/tenencias/nueva/"
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800"
          >
            <PlusIcon width={15} height={15} />
            Nueva tenencia
          </Link>
        </div>
      </div>
      <PortfolioGate>{(portfolio) => <PortfolioHoldings key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

interface Data {
  positions: Position[];
  // Detalle de cada lote (fecha, tipo de sede, notas). Array y no Map: useLoad
  // lo guarda en sessionStorage como JSON, y un Map volvería como {}.
  holdingList: Holding[];
  pricesAsOf: string | null;
}

async function loadData(portfolioId: string): Promise<Data> {
  const [dashboard, holdings] = await Promise.all([api.dashboard(portfolioId), api.listHoldings(portfolioId)]);
  return {
    positions: dashboard.metrics.positions,
    holdingList: holdings,
    pricesAsOf: dashboard.pricesAsOf,
  };
}

function PortfolioHoldings({ portfolio }: { portfolio: Portfolio }) {
  const [data, , reload] = useLoad(() => loadData(portfolio.id), [portfolio.id]);
  // Lote recién cargado o editado, que llega por la URL para resaltarlo.
  const params = useSearchParams();
  const highlighted = params.get("lote");
  // Si se llegó desde una transferencia, el lote resaltado es el de destino.
  const transferred = params.get("transferencia") === "1";
  const [showSaved, setShowSaved] = useState(true);
  // Filtros y activo abierto que pueden llegar por la URL desde el dashboard
  // (?sede=, ?clase=, ?activo=clase-SÍMBOLO).
  const [source, setSource] = useState(() => sourceKey(params.get("sede") ?? ""));
  const [assetClass, setAssetClass] = useState(() => params.get("clase") ?? "");
  const openedAsset = params.get("activo");
  // Etiqueta elegida (#hashtag en las notas del lote, issue #109).
  const tag = params.get("etiqueta");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  // Posiciones expandidas. Vive acá para que sobrevivan a la recarga después
  // de borrar un lote. Arranca abierta la del lote resaltado.
  const [open, setOpen] = useState<Set<string> | null>(null);

  if (data.state === "loading") return <Status variant="list">Cargando tenencias…</Status>;
  if (data.state === "error") return <ErrorBox message={data.message} onRetry={reload} />;

  const { positions, holdingList } = data.data;
  const holdings = new Map((holdingList ?? []).map((h) => [h.id, h]));
  if (positions.length === 0) {
    return (
      <div className="mt-12 text-center">
        <p className="text-sm text-neutral-500">Todavía no cargaste tenencias.</p>
        <Link
          href="/tenencias/nueva/"
          className="mt-4 inline-block rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          Cargar mi primera tenencia
        </Link>
      </div>
    );
  }

  const expanded =
    open ??
    new Set(
      positions
        .filter((p) => p.lots.some((l) => l.id === highlighted) || positionKey(p) === openedAsset)
        .map(positionKey),
    );
  const toggle = (key: string) => {
    const next = new Set(expanded);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };

  const sources = knownSources([...holdings.values()]);
  const matchesSource = (lot: LotValuation) => !source || sourceKey(lot.sourceName) === source;
  const visible = sortPositions(
    positions.filter(
      (p) =>
        (!assetClass || p.assetClass === assetClass) &&
        p.lots.some(matchesSource) &&
        matchesSearch(p, search) &&
        (!tag || p.lots.some((l) => extractTags(holdings.get(l.id)?.notes).includes(tag))),
    ),
    sort,
  );
  const classesInUse = ASSET_CLASS_OPTIONS.filter((o) => positions.some((p) => p.assetClass === o.value));
  const filtered = Boolean(source || assetClass || search.trim());

  function exportCsv() {
    const csv = holdingsCsv(visible, (p) => p.lots.filter(matchesSource), portfolio.baseCurrency, assetClassLabel);
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `tenencias-${portfolio.name.replace(/[^\w-]+/g, "_")}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      {showSaved && highlighted && holdings.has(highlighted) && (
        <p role="status" className="mt-4 rounded-md bg-emerald-50 px-4 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
          {transferred ? "Transferencia registrada." : "Tenencia guardada."}
        </p>
      )}

      <UpcomingLockups holdings={[...holdings.values()]} />

      <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex-1 sm:max-w-xs">
          <span className="sr-only">Buscar por símbolo o sede</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar símbolo o sede"
            className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 dark:border-neutral-700"
          />
        </label>
        <FilterSelect label="Sede" value={source} onChange={setSource}>
          <option value="">Todas las sedes</option>
          {sources.map((s) => (
            <option key={s.name} value={sourceKey(s.name)}>
              {s.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect label="Clase de activo" value={assetClass} onChange={setAssetClass}>
          <option value="">Todas las clases</option>
          {classesInUse.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </FilterSelect>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setSource("");
              setAssetClass("");
              setSearch("");
            }}
            className="text-neutral-500 underline"
          >
            Limpiar filtros
          </button>
        )}
        <button
          type="button"
          onClick={exportCsv}
          disabled={visible.length === 0}
          className="ml-auto rounded-md border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          Exportar CSV
        </button>
      </div>

      <TagBar tags={tagCounts([...holdings.values()].map((h) => h.notes))} active={tag} />

      {visible.length === 0 ? (
        <p className="mt-8 text-sm text-neutral-500">Ninguna tenencia coincide con los filtros.</p>
      ) : (
        <PositionsTable
          positions={visible}
          holdings={holdings}
          currency={portfolio.baseCurrency}
          matchesSource={matchesSource}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key))}
          highlighted={highlighted}
          expanded={expanded}
          onToggle={toggle}
          onChanged={() => {
            setShowSaved(false);
            reload();
          }}
        />
      )}
    </>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex items-center gap-2">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 dark:border-neutral-700"
      >
        {children}
      </select>
    </label>
  );
}

const TH = "px-3 py-2 text-left text-xs font-medium text-neutral-500";
const TH_NUM = `${TH} text-right`;
const TD = "px-3 py-3 align-top";
const TD_NUM = `${TD} text-right tabular-nums`;

function PositionsTable({
  positions,
  holdings,
  currency,
  matchesSource,
  sort,
  onSort,
  highlighted,
  expanded,
  onToggle,
  onChanged,
}: {
  positions: Position[];
  holdings: Map<string, Holding>;
  currency: string;
  matchesSource: (lot: LotValuation) => boolean;
  sort: Sort;
  onSort: (key: SortKey) => void;
  highlighted: string | null;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  onChanged: () => void;
}) {

  return (
    // La tabla scrollea dentro de su caja en pantallas angostas; la página no.
    <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="border-b border-neutral-200 dark:border-neutral-800">
          <tr>
            <SortHeader label="Activo" column="symbol" sort={sort} onSort={onSort} />
            <SortHeader label="Cantidad" column="quantity" sort={sort} onSort={onSort} numeric />
            <SortHeader label="Valor" column="value" sort={sort} onSort={onSort} numeric />
            <SortHeader label="Costo promedio" column="averageCost" sort={sort} onSort={onSort} numeric />
            <SortHeader label="Ganancia no realizada" column="unrealizedGain" sort={sort} onSort={onSort} numeric />
            <SortHeader label="Sedes" column="sources" sort={sort} onSort={onSort} numeric />
          </tr>
        </thead>
        <tbody>
          {positions.map((position) => {
            const key = positionKey(position);
            const isOpen = expanded.has(key);
            const lots = position.lots.filter(matchesSource);
            const hiddenLots = position.lots.length - lots.length;
            return (
              <Fragment key={key}>
                <tr className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
                  <td className={TD}>
                    <button
                      type="button"
                      onClick={() => onToggle(key)}
                      aria-expanded={isOpen}
                      aria-controls={`lots-${key}`}
                      className="flex items-start gap-2 text-left"
                    >
                      <span aria-hidden className="mt-0.5 inline-block w-3 text-neutral-500">
                        {isOpen ? "▾" : "▸"}
                      </span>
                      <span>
                        <span className="font-semibold">{position.symbol}</span>
                        <span className="block text-xs text-neutral-500">
                          {assetClassLabel(position.assetClass)} · {position.lots.length}{" "}
                          {position.lots.length === 1 ? "lote" : "lotes"}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td className={TD_NUM}>{quantity(position.quantity)}</td>
                  <td className={TD_NUM}>
                    {position.value === null ? (
                      <span className="text-neutral-500">Sin precio</span>
                    ) : (
                      <>
                        {money(position.value, currency)}
                        <span className="block text-xs text-neutral-500">{percent(position.sharePercent)}</span>
                      </>
                    )}
                  </td>
                  <td className={TD_NUM}>
                    {position.averageCost === null ? (
                      <span className="text-neutral-500">Sin costo base</span>
                    ) : (
                      money(position.averageCost, currency)
                    )}
                  </td>
                  <td className={TD_NUM}>
                    <Gain value={position.unrealizedGain} percentValue={position.unrealizedGainPercent} currency={currency} />
                  </td>
                  <td className={TD_NUM}>{position.sources}</td>
                </tr>
                {isOpen && (
                  <tr id={`lots-${key}`} className="border-b border-neutral-100 bg-neutral-50 last:border-0 dark:border-neutral-900 dark:bg-neutral-900/40">
                    <td colSpan={6} className="px-3 py-3">
                      <LotsTable
                        lots={lots}
                        symbol={position.symbol}
                        holdings={holdings}
                        currency={currency}
                        highlighted={highlighted}
                        onChanged={onChanged}
                      />
                      <Link
                        href={assetHref(position.symbol, position.assetClass)}
                        className="mt-2 inline-block text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        Ver gráfico de precio de {position.symbol}
                      </Link>
                      {hiddenLots > 0 && (
                        <p className="mt-2 text-xs text-neutral-500">
                          {hiddenLots === 1 ? "1 lote más en otra sede" : `${hiddenLots} lotes más en otras sedes`}, fuera
                          del filtro. Los totales de la fila incluyen todas las sedes.
                        </p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Etiquetas del portfolio (issue #109): cada una filtra la tabla por los
// lotes que la tienen en sus notas.
function TagBar({ tags, active }: { tags: Array<{ tag: string; count: number }>; active: string | null }) {
  if (tags.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs" aria-label="Etiquetas">
      <span className="text-neutral-500">Etiquetas:</span>
      {tags.map(({ tag, count }) => (
        <Link
          key={tag}
          href={active === tag ? "/tenencias/" : `/tenencias/?etiqueta=${encodeURIComponent(tag)}`}
          aria-current={active === tag ? "true" : undefined}
          className={`rounded-full border px-2 py-0.5 ${
            active === tag
              ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
              : "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900"
          }`}
        >
          #{tag} <span className="opacity-60">{count}</span>
          {active === tag && <span aria-label="Quitar filtro"> ×</span>}
        </Link>
      ))}
    </div>
  );
}

function LotNotes({ notes }: { notes: string | null }) {
  const text = notesWithoutTags(notes);
  const tags = extractTags(notes);
  if (!text && tags.length === 0) return null;
  return (
    <div className="mt-0.5 max-w-xs text-xs text-neutral-500">
      {text && <span className="block truncate" title={text}>{text}</span>}
      {tags.length > 0 && (
        <span className="mt-0.5 flex flex-wrap gap-1">
          {tags.map((t) => (
            <Link key={t} href={`/tenencias/?etiqueta=${encodeURIComponent(t)}`} className="rounded-full bg-neutral-100 px-1.5 hover:underline dark:bg-neutral-800">
              #{t}
            </Link>
          ))}
        </span>
      )}
    </div>
  );
}

// Encabezado que ordena la tabla al hacer clic; aria-sort indica el orden.
function SortHeader({
  label,
  column,
  sort,
  onSort,
  numeric = false,
}: {
  label: string;
  column: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  numeric?: boolean;
}) {
  const active = sort.key === column;
  return (
    <th className={numeric ? TH_NUM : TH} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-neutral-100 ${active ? "text-neutral-900 dark:text-neutral-100" : ""}`}
      >
        {label}
        <span aria-hidden className={active ? "" : "opacity-0"}>
          {active && sort.dir === "asc" ? "↑" : "↓"}
        </span>
      </button>
    </th>
  );
}

// También es el valor de ?activo= en la URL (lo arma el dashboard).
export const positionKey = (p: Pick<Position, "assetClass" | "symbol">) => `${p.assetClass}-${p.symbol}`;

function Gain({ value, percentValue, currency }: { value: string | null; percentValue?: string | null; currency: string }) {
  if (value === null) return <span className="text-neutral-500">—</span>;
  const n = Number(value);
  const tone = n > 0 ? "text-emerald-700 dark:text-emerald-400" : n < 0 ? "text-red-700 dark:text-red-400" : "";
  return (
    <span className={tone}>
      {signedMoney(value, currency)}
      {percentValue !== undefined && <span className="block text-xs">{percent(percentValue, true)}</span>}
    </span>
  );
}

function LotsTable({
  lots,
  symbol,
  holdings,
  currency,
  highlighted,
  onChanged,
}: {
  lots: LotValuation[];
  symbol: string;
  holdings: Map<string, Holding>;
  currency: string;
  highlighted: string | null;
  onChanged: () => void;
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          <th className={TH}>Sede</th>
          <th className={TH_NUM}>Cantidad</th>
          <th className={TH_NUM}>Costo por unidad</th>
          <th className={TH}>Fecha</th>
          <th className={TH_NUM}>Valor</th>
          <th className={TH_NUM}>Ganancia</th>
          <th className={TH}>
            <span className="sr-only">Acciones</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {lots.map((lot) => (
          <LotRow
            key={lot.id}
            lot={lot}
            symbol={symbol}
            holding={holdings.get(lot.id)}
            currency={currency}
            highlighted={lot.id === highlighted}
            onChanged={onChanged}
          />
        ))}
      </tbody>
    </table>
  );
}

function LotRow({
  lot,
  symbol,
  holding,
  currency,
  highlighted,
  onChanged,
}: {
  lot: LotValuation;
  symbol: string;
  holding: Holding | undefined;
  currency: string;
  highlighted: boolean;
  onChanged: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    setError(null);
    try {
      await api.deleteHolding(lot.id);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
      setPending(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <tr className={highlighted ? "bg-emerald-50 dark:bg-emerald-950/30" : undefined}>
        <td className="px-3 py-2">
          <div>{lot.sourceName}</div>
          <LotNotes notes={holding?.notes ?? null} />
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{quantity(lot.quantity)}</td>
        <td className="px-3 py-2 text-right tabular-nums">
          {lot.costBasis === null ? <span className="text-neutral-500">—</span> : money(lot.costBasis, currency)}
        </td>
        <td className="px-3 py-2">
          <div>{holding?.acquiredAt ? day(holding.acquiredAt) : <span className="text-neutral-500">—</span>}</div>
          {holding?.lockupExpiry && (
            <div className="text-xs text-amber-700 dark:text-amber-300">
              Lockup: {day(holding.lockupExpiry)}
            </div>
          )}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">
          {lot.value === null ? <span className="text-neutral-500">—</span> : money(lot.value, currency)}
        </td>
        <td className="px-3 py-2 text-right tabular-nums">
          <Gain value={lot.unrealizedGain} currency={currency} />
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-right">
          {confirming ? (
            <span className="inline-flex items-center gap-2">
              <span className="text-neutral-500">¿Borrar?</span>
              <button
                type="button"
                onClick={remove}
                disabled={pending}
                className="font-semibold text-red-700 hover:underline disabled:opacity-60 dark:text-red-400"
              >
                {pending ? "Borrando…" : "Sí, borrar"}
              </button>
              <button type="button" onClick={() => setConfirming(false)} disabled={pending} className="text-neutral-500 hover:underline">
                Cancelar
              </button>
            </span>
          ) : (
            <span className="inline-flex items-center gap-3">
              <Link
                href={`/tenencias/vender/?id=${encodeURIComponent(lot.id)}`}
                className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                aria-label={`Vender ${symbol} desde ${lot.sourceName}`}
              >
                Vender
              </Link>
              <Link
                href={`/tenencias/transferir/?id=${encodeURIComponent(lot.id)}`}
                className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                aria-label={`Transferir el lote de ${symbol} en ${lot.sourceName} a otra sede`}
              >
                Transferir
              </Link>
              <Link
                href={`/tenencias/editar/?id=${encodeURIComponent(lot.id)}`}
                className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                aria-label={`Editar el lote de ${symbol} en ${lot.sourceName}`}
              >
                Editar
              </Link>
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="text-neutral-500 hover:text-red-700 hover:underline"
                aria-label={`Borrar el lote de ${symbol} en ${lot.sourceName}`}
              >
                Borrar
              </button>
            </span>
          )}
        </td>
      </tr>
      {error && (
        <tr>
          <td colSpan={7} className="px-3 pb-2">
            <p role="alert" className="text-xs text-red-700 dark:text-red-300">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

type LockupWindow = 7 | 30 | "all";

function lockupDaysLeft(iso: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const expiryUtc = Date.parse(`${iso.slice(0, 10)}T00:00:00.000Z`);
  return Math.round((expiryUtc - todayUtc) / 86_400_000);
}

function UpcomingLockups({ holdings }: { holdings: Holding[] }) {
  const [windowDays, setWindowDays] = useState<LockupWindow>(30);

  const withLockup = holdings
    .filter((h): h is Holding & { lockupExpiry: string } => Boolean(h.lockupExpiry))
    .map((h) => ({ holding: h, daysLeft: lockupDaysLeft(h.lockupExpiry) }))
    .sort((a, b) => a.daysLeft - b.daysLeft || a.holding.symbol.localeCompare(b.holding.symbol));

  const visible =
    windowDays === "all"
      ? withLockup
      : withLockup.filter((item) => item.daysLeft <= windowDays);

  return (
    <section
      aria-labelledby="lockups-title"
      className="mt-6 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="lockups-title" className="text-sm font-semibold">
            Vencimientos de lockup
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            Lotes con fecha de liberación programada. Si activaste las notificaciones en{" "}
            <Link href="/alertas/" className="text-emerald-700 underline dark:text-emerald-400">
              Alertas
            </Link>
            , recibirás un aviso push 3 días y 1 día antes.
          </p>
        </div>
        {withLockup.length > 0 && (
          <div className="flex gap-1.5 text-xs">
            {([7, 30, "all"] as const).map((opt) => (
              <button
                key={String(opt)}
                type="button"
                onClick={() => setWindowDays(opt)}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-medium transition ${
                  windowDays === opt
                    ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                    : "border border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
                }`}
              >
                {opt === "all" ? `Todos (${withLockup.length})` : `${opt} días`}
              </button>
            ))}
          </div>
        )}
      </div>

      {withLockup.length === 0 ? (
        <p className="mt-3 text-xs text-neutral-500">
          No tenés lotes con lockup cargado. Podés indicar una fecha de fin de bloqueo al crear o editar una tenencia.
        </p>
      ) : visible.length === 0 ? (
        <p className="mt-3 text-xs text-neutral-500">
          No hay vencimientos en los próximos {windowDays} días.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100 text-sm dark:divide-neutral-900">
          {visible.map(({ holding, daysLeft }) => {
            const badge =
              daysLeft < 0
                ? { text: "Liberado", cls: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300" }
                : daysLeft === 0
                  ? { text: "Se libera hoy", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" }
                  : daysLeft <= 3
                    ? {
                        text: daysLeft === 1 ? "Mañana" : `En ${daysLeft} días`,
                        cls: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
                      }
                    : {
                        text: `En ${daysLeft} días`,
                        cls: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
                      };

            return (
              <li key={holding.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{holding.symbol}</span>
                    <span className="tabular-nums text-neutral-600 dark:text-neutral-300">
                      {quantity(holding.quantity)}
                    </span>
                    <span className="text-xs text-neutral-500">en {holding.sourceName}</span>
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                      {badge.text}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-500">
                    Vence el {day(holding.lockupExpiry)} · {assetClassLabel(holding.assetClass)}
                  </p>
                </div>
                <Link
                  href={`/tenencias/editar/?id=${encodeURIComponent(holding.id)}`}
                  className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  Editar lote
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
