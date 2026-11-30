"use client";

import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { SavingsGoalScreen } from "@/components/savings-goal";

// Objetivo de ahorro (sección propia).
export default function SavingsGoalPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <SavingsGoalScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
