"use client";

import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { Status } from "@/components/feedback";
import { TermDepositScreen } from "@/components/term-deposits";

// Alta y edición de plazos fijos y FCI (issue #171).
export default function TermDepositPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          {/* useSearchParams necesita Suspense en el export estático. */}
          <Suspense fallback={<Status>Cargando…</Status>}>
            <TermDepositScreen />
          </Suspense>
        </main>
      </div>
    </RequireAuth>
  );
}
