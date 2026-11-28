import { AlertsScreen } from "@/components/alerts";
import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";

export default function AlertsPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <AlertsScreen />
        </main>
      </div>
    </RequireAuth>
  );
}