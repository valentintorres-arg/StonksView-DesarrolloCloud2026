"use client";

import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { AssetDetailScreen } from "@/components/asset-detail";
import { RequireAuth } from "@/components/auth-guards";
import { Status } from "@/components/feedback";

// Detalle de un activo con su gráfico de precio (tarea 5.12).
export default function AssetPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          {/* useSearchParams necesita Suspense en el export estático. */}
          <Suspense fallback={<Status>Cargando…</Status>}>
            <AssetDetailScreen />
          </Suspense>
        </main>
      </div>
    </RequireAuth>
  );
}
