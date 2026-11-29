"use client";

// Barra superior de las pantallas privadas: marca, navegación con íconos, alta
// de tenencia (siempre visible, según la spec), tema, email y cierre de
// sesión. En el celular la navegación pasa a una barra fija abajo.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import {
  AlertIcon,
  DashboardIcon,
  HoldingsIcon,
  Logo,
  LogoutIcon,
  MarketIcon,
  MoonIcon,
  PlusIcon,
  RebalanceIcon,
  SunIcon,
  SystemIcon,
} from "@/components/icons";
import { useAuth } from "@/lib/auth";
import { applyTheme, readTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";

const SECTIONS: Array<{ href: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
  { href: "/", label: "Dashboard", icon: DashboardIcon },
  { href: "/tenencias/", label: "Tenencias", icon: HoldingsIcon },
  { href: "/mercado/", label: "Mercado", icon: MarketIcon },
  { href: "/alertas/", label: "Alertas", icon: AlertIcon },
  { href: "/rebalanceo/", label: "Rebalanceo", icon: RebalanceIcon },
];

function useActive() {
  const pathname = usePathname();
  return (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href) || `${pathname}/` === href;
}

export function AppHeader() {
  const { auth, signOut } = useAuth();
  const email = auth.status === "signed-in" ? auth.session.user.email : null;
  const isActive = useActive();

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-background/80 backdrop-blur dark:border-neutral-800">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" aria-label="StonksView, ir al dashboard">
              <Logo className="text-base" />
            </Link>
            <nav aria-label="Principal" className="hidden items-center gap-1 text-sm md:flex">
              {SECTIONS.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 font-medium transition-colors ${
                      active
                        ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                    }`}
                  >
                    <Icon width={18} height={18} />
                    <span className="hidden lg:inline">{label}</span>
                    <span className="sr-only lg:hidden">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Link
              href="/tenencias/nueva/"
              aria-label="Nueva tenencia"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white shadow-sm hover:bg-emerald-800"
            >
              <PlusIcon width={16} height={16} />
              <span className="hidden sm:inline">Nueva tenencia</span>
            </Link>
            <ThemeToggle />
            <span className="hidden max-w-48 truncate text-neutral-500 xl:inline" title={email ?? undefined}>
              {email}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="grid h-9 w-9 place-items-center rounded-lg border border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
            >
              <LogoutIcon width={18} height={18} />
            </button>
          </div>
        </div>
      </header>

      <nav
        data-mobile-nav
        aria-label="Principal (celular)"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-neutral-800"
      >
        <ul className="grid grid-cols-5">
          {SECTIONS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${
                    active ? "text-emerald-700 dark:text-emerald-400" : "text-neutral-500"
                  }`}
                >
                  <Icon width={22} height={22} />
                  <span className="max-w-full truncate px-0.5">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

const NEXT: Record<ThemeChoice, ThemeChoice> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<ThemeChoice, string> = { system: "Tema del sistema", light: "Tema claro", dark: "Tema oscuro" };

function ThemeToggle() {
  // En el HTML estático no se sabe la elección: se asume "system" y se
  // corrige al hidratar.
  const choice = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as ThemeChoice);
  const Icon = choice === "light" ? SunIcon : choice === "dark" ? MoonIcon : SystemIcon;
  return (
    <button
      type="button"
      onClick={() => applyTheme(NEXT[choice])}
      aria-label={`${LABEL[choice]}. Cambiar a ${LABEL[NEXT[choice]].toLowerCase()}`}
      title={LABEL[choice]}
      className="grid h-9 w-9 place-items-center rounded-lg border border-neutral-200 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
    >
      <Icon width={18} height={18} />
    </button>
  );
}
