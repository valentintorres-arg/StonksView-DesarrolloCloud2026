import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { IncomeScreen } from "@/components/income";

export default function IncomePage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <IncomeScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
