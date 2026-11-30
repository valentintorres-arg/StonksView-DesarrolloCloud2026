"use client";

import { useMemo, useState } from "react";
import { ErrorBox, Status } from "@/components/feedback";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, type Portfolio, type PriceAlert } from "@/lib/api";
import { ASSET_CLASS_OPTIONS, assetClassLabel, day, money } from "@/lib/format";
import { errorMessage, useLoad } from "@/lib/use-load";

interface SymbolSuggestion {
  symbol: string;
  assetClass: string;
  inHoldings: boolean;
  inAlerts: boolean;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function AlertsScreen() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Alertas de precio</h1>
        <PushToggleButton />
      </div>
      <PortfolioGate>{(portfolio) => <PortfolioAlerts key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

function PushToggleButton() {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function enablePush() {
    setBusy(true);
    setStatus(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setStatus("Tu navegador no soporta notificaciones Web Push.");
        return;
      }
      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapidKey) {
        setStatus("Falta configurar NEXT_PUBLIC_VAPID_PUBLIC_KEY en el entorno.");
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus("Permiso de notificaciones denegado.");
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        }));

      await api.registerPushSubscription({
        endpoint: sub.endpoint,
        p256dh: arrayBufferToBase64Url(sub.getKey("p256dh")),
        auth: arrayBufferToBase64Url(sub.getKey("auth")),
      });

      setStatus("Notificaciones activadas en este navegador.");
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void enablePush()}
        disabled={busy}
        className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
      >
        {busy ? "Activando…" : "Activar notificaciones Push"}
      </button>
      {status && <p className="text-xs text-neutral-500">{status}</p>}
    </div>
  );
}

function SymbolCombobox({
  value,
  suggestions,
  onChange,
  onSelect,
}: {
  value: string;
  suggestions: SymbolSuggestion[];
  onChange: (value: string) => void;
  onSelect: (item: SymbolSuggestion) => void;
}) {
  const [open, setOpen] = useState(false);

  const filtered = useMemo(() => {
    const query = value.trim().toUpperCase();
    if (!query) return suggestions;
    return suggestions.filter(
      (s) => s.symbol.includes(query) || assetClassLabel(s.assetClass).toUpperCase().includes(query),
    );
  }, [suggestions, value]);

  return (
    <div className="relative">
      <input
        type="text"
        required
        autoComplete="off"
        placeholder="Símbolo (ej. BTC)"
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        className="w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
      />

      {open && filtered.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-800 dark:bg-neutral-950"
        >
          {filtered.map((item) => {
            const origin =
              item.inHoldings && item.inAlerts
                ? "Cartera y alertas"
                : item.inHoldings
                  ? "En cartera"
                  : "En alertas";

            return (
              <li key={item.symbol} role="option" aria-selected={value.trim().toUpperCase() === item.symbol}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelect(item);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="font-semibold">{item.symbol}</span>
                    <span className="block text-[11px] text-neutral-500">{origin}</span>
                  </div>
                  <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {assetClassLabel(item.assetClass)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PortfolioAlerts({ portfolio }: { portfolio: Portfolio }) {
  const [data, , reload] = useLoad(() => api.listAlerts(portfolio.id), [portfolio.id]);
  const [holdingsData] = useLoad(() => api.listHoldings(portfolio.id), [portfolio.id]);
  const [symbol, setSymbol] = useState("");
  const [assetClass, setAssetClass] = useState("crypto");
  const [condition, setCondition] = useState<"above" | "below">("above");
  const [targetPrice, setTargetPrice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const suggestions = useMemo<SymbolSuggestion[]>(() => {
    const map = new Map<string, SymbolSuggestion>();

    if (holdingsData.state === "ready") {
      for (const h of holdingsData.data) {
        const key = h.symbol.trim().toUpperCase();
        if (!key) continue;
        const existing = map.get(key);
        if (existing) {
          existing.inHoldings = true;
        } else {
          map.set(key, {
            symbol: key,
            assetClass: h.assetClass,
            inHoldings: true,
            inAlerts: false,
          });
        }
      }
    }

    if (data.state === "ready") {
      for (const a of data.data) {
        const key = a.symbol.trim().toUpperCase();
        if (!key) continue;
        const existing = map.get(key);
        if (existing) {
          existing.inAlerts = true;
        } else {
          map.set(key, {
            symbol: key,
            assetClass: a.assetClass,
            inHoldings: false,
            inAlerts: true,
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [holdingsData, data]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await api.createAlert(portfolio.id, {
        symbol: symbol.trim().toUpperCase(),
        assetClass,
        condition,
        targetPrice: targetPrice.trim().replace(",", "."),
      });
      setSymbol("");
      setTargetPrice("");
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(alert: PriceAlert) {
    try {
      await api.updateAlert(alert.id, { active: !alert.active });
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    }
  }

  async function removeAlert(alertId: string) {
    try {
      await api.deleteAlert(alertId);
      reload();
    } catch (err) {
      setFormError(errorMessage(err));
    }
  }

  return (
    <div className="mt-6 space-y-8">
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
      >
        <h2 className="text-sm font-semibold">Nueva alerta</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <SymbolCombobox
            value={symbol}
            suggestions={suggestions}
            onChange={setSymbol}
            onSelect={(item) => {
              setSymbol(item.symbol);
              setAssetClass(item.assetClass);
            }}
          />
          <select
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
          >
            {ASSET_CLASS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as "above" | "below")}
            className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
          >
            <option value="above">Sube por encima de</option>
            <option value="below">Baja por debajo de</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            required
            placeholder="Precio objetivo (USD)"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            className="rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
          />
        </div>

        <div className="mt-3 flex items-center gap-4">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {submitting ? "Guardando…" : "Crear alerta"}
          </button>
          {formError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">
              {formError}
            </p>
          )}
        </div>
      </form>

      {data.state === "loading" && <Status>Cargando alertas…</Status>}
      {data.state === "error" && <ErrorBox message={data.message} onRetry={reload} />}
      {data.state === "ready" && data.data.length === 0 && (
        <p className="text-sm text-neutral-500">Todavía no creaste ninguna alerta de precio.</p>
      )}
      {data.state === "ready" && data.data.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
          <table className="w-full text-sm">
            <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500 dark:border-neutral-800">
              <tr>
                <th className="px-3 py-2 font-medium">Activo</th>
                <th className="px-3 py-2 font-medium">Condición</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="px-3 py-2 text-right font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((alert) => (
                <tr key={alert.id} className="border-b border-neutral-100 last:border-0 dark:border-neutral-900">
                  <td className="px-3 py-3">
                    <span className="font-semibold">{alert.symbol}</span>
                    <span className="block text-xs text-neutral-500">{assetClassLabel(alert.assetClass)}</span>
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {alert.condition === "above" ? "Mayor o igual a " : "Menor o igual a "}
                    <strong>{money(alert.targetPrice, portfolio.baseCurrency)}</strong>
                  </td>
                  <td className="px-3 py-3">
                    {alert.active ? (
                      <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                        Activa
                      </span>
                    ) : alert.triggeredAt ? (
                      <span className="text-xs text-neutral-500">Disparada el {day(alert.triggeredAt)}</span>
                    ) : (
                      <span className="text-xs text-neutral-500">Pausada</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <span className="inline-flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void toggleActive(alert)}
                        className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        {alert.active ? "Pausar" : "Reactivar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeAlert(alert.id)}
                        className="text-neutral-500 hover:text-red-700 hover:underline"
                      >
                        Borrar
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}