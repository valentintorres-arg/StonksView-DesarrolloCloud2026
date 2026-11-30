"use client";

import { AccountScreen } from "@/components/account";
import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";

// Mi cuenta: exportar datos y borrar la cuenta (issue #117).
export default function AccountPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <AccountScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
