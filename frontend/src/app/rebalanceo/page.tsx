import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { RebalanceScreen } from "@/components/rebalance";

export default function RebalancePage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <RebalanceScreen />
        </main>
      </div>
    </RequireAuth>
  );
}