"use client";

// Mi cuenta (issue #117): apariencia, clave de IA, exportar todos los datos en
// JSON y borrar la cuenta.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AppearanceSettings } from "@/components/appearance-settings";
import { LlmSettingsForm } from "@/components/llm-settings-form";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { errorMessage } from "@/lib/use-load";

const BUTTON =
  "rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900";

// Junta todo lo de cada portfolio. Lo que falle queda como error en el archivo.
async function collectData() {
  const portfolios = await api.listPortfolios();
  const settle = async <T,>(p: Promise<T>) => p.catch((e: unknown) => ({ error: errorMessage(e) }));
  return {
    exportedAt: new Date().toISOString(),
    portfolios: await Promise.all(
      portfolios.map(async (p) => ({
        ...p,
        holdings: await settle(api.listHoldings(p.id)),
        operations: await settle(api.listOperations(p.id)),
        snapshots: await settle(api.listSnapshots(p.id)),
        alerts: await settle(api.listAlerts(p.id)),
        insights: await settle(api.listInsights(p.id)),
      })),
    ),
  };
}

export function AccountScreen() {
  const router = useRouter();
  const { auth } = useAuth();
  const email = auth.status === "signed-in" ? auth.session.user.email : null;
  const [exporting, setExporting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function exportData() {
    setExporting(true);
    setError(null);
    try {
      const data = await collectData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `stonksview-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  async function deleteAccount() {
    setDeleting(true);
    setError(null);
    try {
      await api.deleteAccount();
      await getSupabase().auth.signOut();
      router.replace("/login/?cuenta-borrada=1");
    } catch (e) {
      setError(errorMessage(e));
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 lg:py-10">
      <h1 className="text-2xl font-bold">Mi cuenta</h1>
      <p className="mt-1 text-sm text-neutral-500">{email}</p>

      <AppearanceSettings />

      <LlmSettingsForm />

      <section className="mt-6 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
        <h2 className="text-sm font-semibold">Exportar mis datos</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Descargá un archivo JSON con tus portfolios, lotes, operaciones, fotos del patrimonio, alertas e insights.
        </p>
        <button type="button" onClick={() => void exportData()} disabled={exporting} className={`mt-4 ${BUTTON}`}>
          {exporting ? "Preparando…" : "Descargar mis datos"}
        </button>
      </section>

      <section className="mt-6 rounded-lg border border-red-200 p-5 dark:border-red-900/60">
        <h2 className="text-sm font-semibold text-red-700 dark:text-red-400">Borrar mi cuenta</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Se borran tu usuario y todos tus datos: portfolios, lotes, operaciones, ventas, fotos, alertas, insights y
          suscripciones a notificaciones. <strong>No se puede deshacer.</strong> Te conviene exportar tus datos antes.
        </p>
        <label htmlFor="confirm-delete" className="mt-4 block text-xs text-neutral-500">
          Escribí BORRAR para confirmar
        </label>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            id="confirm-delete"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm dark:border-neutral-700"
          />
          <button
            type="button"
            onClick={() => void deleteAccount()}
            disabled={deleting || confirm !== "BORRAR"}
            className="rounded-md bg-red-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleting ? "Borrando…" : "Borrar mi cuenta"}
          </button>
        </div>
      </section>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
