"use client";

import Link from "next/link";
import { useState } from "react";
import { PortfolioGate } from "@/components/portfolio-gate";
import { api, ApiError, type CsvImportResult, type CsvLineError, type Portfolio } from "@/lib/api";
import { detectCsvFormat, FORMAT_LABEL } from "@/lib/csv-format";
import { ASSET_CLASS_OPTIONS } from "@/lib/format";

const FIELD = "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700";

const SAMPLE_CSV = [
  "symbol,asset_class,quantity,cost_basis,source_type,source_name,acquired_at",
  "BTC,crypto,0.25,62000,exchange,Binance,2026-03-15",
  "ETH,crypto,1.5,3100,wallet,Ledger,2026-04-02",
  "SPY,etf,5,510.50,broker,IOL,2026-05-10",
].join("\n");

function previewLines(raw: string): string[][] {
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);
  const first = lines[0] ?? "";
  const delimiter = first.includes(";") && !first.includes(",") ? ";" : ",";
  return lines.map((line) => line.split(delimiter).map((cell) => cell.trim()));
}

export function CsvImportScreen() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-bold">Importar tenencias por CSV</h1>
      <PortfolioGate>{(portfolio) => <CsvImportForm key={portfolio.id} portfolio={portfolio} />}</PortfolioGate>
    </div>
  );
}

function CsvImportForm({ portfolio }: { portfolio: Portfolio }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [sourceName, setSourceName] = useState("");
  const [assetClass, setAssetClass] = useState("cedear");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<CsvLineError[]>([]);

  function handleDownloadSample() {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "stonksview-ejemplo.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setResult(null);
    setErrorMessage(null);
    setLineErrors([]);

    if (!file) {
      setFileName(null);
      setCsvText("");
      return;
    }

    setFileName(file.name);
    setCsvText(await file.text());
  }

  async function handleImport(event: React.FormEvent) {
    event.preventDefault();
    if (!csvText.trim()) return;

    setSubmitting(true);
    setResult(null);
    setErrorMessage(null);
    setLineErrors([]);

    try {
      setResult(
        await api.importHoldingsCsv(portfolio.id, csvText, {
          ...(format !== "stonksview" && sourceName.trim() ? { sourceName: sourceName.trim() } : {}),
          ...(format === "broker_ar" ? { assetClass } : {}),
        }),
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        setLineErrors(err.errors);
      } else {
        setErrorMessage("No se pudo importar el archivo. Intentá de nuevo.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  const preview = csvText ? previewLines(csvText) : [];
  const format = preview[0] ? detectCsvFormat(preview[0]) : null;

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-neutral-500">
          Cargá varios lotes de una sola vez en <strong className="text-neutral-900 dark:text-neutral-100">{portfolio.name}</strong>. Si alguna fila tiene errores, no se importa ninguna.
        </p>
        <button
          type="button"
          onClick={handleDownloadSample}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
        >
          Descargar CSV de ejemplo
        </button>
      </div>

      <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-400">
        <p className="font-medium text-neutral-800 dark:text-neutral-200">Formatos que se reconocen solos:</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            <strong>StonksView:</strong>{" "}
            <code className="break-all">symbol, asset_class, quantity, cost_basis, source_type, source_name, acquired_at</code>
          </li>
          <li>
            <strong>Binance:</strong> Órdenes → Historial de operaciones spot → Exportar (CSV). Cada compra es un lote; las
            ventas se saltean.
          </li>
          <li>
            <strong>Brokers argentinos</strong> (IOL, Balanz, Bull Market, Cocos…): el historial de operaciones o el reporte
            de cartera guardado como CSV, con columnas como Símbolo o Especie, Cantidad y Precio.
          </li>
        </ul>
      </div>

      <form onSubmit={handleImport} className="space-y-4">
        <div>
          <label htmlFor="csv-file" className="block text-sm font-medium">
            Archivo CSV
          </label>
          <input
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="mt-2 block w-full text-sm text-neutral-500 file:mr-4 file:rounded-md file:border file:border-neutral-300 file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-neutral-50 dark:file:border-neutral-700 dark:file:text-neutral-200 dark:hover:file:bg-neutral-900"
          />
          {fileName && <p className="mt-1 text-xs text-neutral-500">Seleccionado: {fileName}</p>}
        </div>

        {preview.length > 0 && (
          <p role="status" className="text-sm">
            {format ? (
              <>
                Formato detectado: <strong>{FORMAT_LABEL[format]}</strong>
              </>
            ) : (
              <span className="text-amber-700 dark:text-amber-400">
                No se reconoce el formato. Revisá los encabezados o usá el CSV de ejemplo.
              </span>
            )}
          </p>
        )}

        {(format === "binance" || format === "broker_ar") && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium">Sede de los lotes</span>
              <input
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                maxLength={60}
                placeholder={format === "binance" ? "Binance" : "IOL, Balanz…"}
                className={FIELD}
              />
            </label>
            {format === "broker_ar" && (
              <label className="block text-sm">
                <span className="font-medium">Clase de activo</span>
                <select value={assetClass} onChange={(e) => setAssetClass(e.target.value)} className={FIELD}>
                  {ASSET_CLASS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {preview.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Vista previa (primeras filas)</p>
            <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
              <table className="min-w-full divide-y divide-neutral-200 text-left text-xs dark:divide-neutral-800">
                <thead className="bg-neutral-50 dark:bg-neutral-900/60">
                  <tr>
                    {preview[0]?.map((cell, i) => (
                      <th key={i} className="px-3 py-2 font-medium text-neutral-500">
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
                  {preview.slice(1).map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c} className="px-3 py-2 tabular-nums">
                          {cell || "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center gap-4 pt-2">
          <button
            type="submit"
            disabled={!csvText.trim() || submitting}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {submitting ? "Importando…" : "Importar tenencias"}
          </button>
          <Link href="/tenencias/" className="text-sm text-neutral-500 hover:underline">
            Volver a tenencias
          </Link>
        </div>
      </form>

      {result !== null && (
        <div
          role="status"
          className="space-y-2 rounded-md bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <p>
            Se importaron <strong>{result.imported}</strong> tenencias correctamente.{" "}
            <Link href="/tenencias/" className="font-semibold underline">
              Ver tenencias
            </Link>
          </p>
          {result.skipped && result.skipped.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer">
                {result.skipped.length} {result.skipped.length === 1 ? "fila salteada" : "filas salteadas"} (no son compras)
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {result.skipped.map((s) => (
                  <li key={s.line}>
                    Línea {s.line}: {s.reason}
                  </li>
                ))}
              </ul>
              <Link href="/tenencias/vender/" className="mt-1 inline-block font-semibold underline">
                Registrar ventas
              </Link>
            </details>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
        >
          <p className="font-medium">{errorMessage}</p>
          {lineErrors.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {lineErrors.map((err, i) => (
                <li key={i}>
                  <strong>Línea {err.line}</strong>
                  {err.field ? ` (${err.field})` : ""}: {err.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}