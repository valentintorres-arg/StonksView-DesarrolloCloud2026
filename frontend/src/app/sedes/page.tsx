"use client";

import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { Status } from "@/components/feedback";
import { SourcesScreen } from "@/components/sources";

// Sedes y desglose por sede (?sede=Nombre).
export default function SourcesPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          {/* useSearchParams necesita Suspense en el export estático. */}
          <Suspense fallback={<Status variant="list">Cargando…</Status>}>
            <SourcesScreen />
          </Suspense>
        </main>
      </div>
    </RequireAuth>
  );
}
