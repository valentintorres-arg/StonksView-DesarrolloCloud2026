import { AppHeader } from "@/components/app-header";
import { RequireAuth } from "@/components/auth-guards";
import { MarketScreen } from "@/components/market";

export default function MarketPage() {
  return (
    <RequireAuth>
      <div className="flex min-h-screen flex-col">
        <AppHeader />
        <main className="flex-1">
          <MarketScreen />
        </main>
      </div>
    </RequireAuth>
  );
}
