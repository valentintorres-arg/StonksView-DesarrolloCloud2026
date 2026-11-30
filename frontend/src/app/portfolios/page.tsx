"use client";

import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { PortfoliosManager } from "@/components/portfolios-manager";

// Gestión de portfolios (issue #91).
export default function PortfoliosPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <PortfoliosManager />
        </main>
      </div>
    </RequireAuth>
  );
}
