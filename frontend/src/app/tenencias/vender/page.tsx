"use client";

import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { Status } from "@/components/feedback";
import { SaleScreen } from "@/components/sale";

export default function SalePage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <Suspense fallback={<Status>Cargando…</Status>}>
            <SaleScreen />
          </Suspense>
        </main>
      </div>
    </RequireAuth>
  );
}
