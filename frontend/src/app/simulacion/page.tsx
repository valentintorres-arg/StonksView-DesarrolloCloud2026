"use client";

import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { StressTestScreen } from "@/components/stress-test";

// Prueba de estrés (issue #107).
export default function StressTestPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <StressTestScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
