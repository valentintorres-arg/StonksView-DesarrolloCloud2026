"use client";

import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { HistoryScreen } from "@/components/history";

// Historial de operaciones (tarea 5.5).
export default function HistoryPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <HistoryScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
