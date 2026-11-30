"use client";

// Barra superior de las pantallas privadas: marca, navegación, alta de
// tenencia (siempre visible, según la spec), tema, email y cierre de sesión.
// En el celular la navegación pasa a una barra fija abajo, con íconos.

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
import { InstallButton } from "@/components/pwa";
import { useAuth } from "@/lib/auth";
import { applyTheme, readTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";

const SECTIONS: Array<{ href: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
  { href: "/", label: "Dashboard", icon: DashboardIcon },
  { href: "/tenencias/", label: "Tenencias", icon: HoldingsIcon },
  { href: "/mercado/", label: "Mercado", icon: MarketIcon },
  { href: "/alertas/", label: "Alertas", icon: AlertIcon },
  { href: "/rebalanceo/", label: "Rebalanceo", icon: RebalanceIcon },
];

const ICON_BUTTON =
  "grid h-9 w-9 place-items-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-900 dark:hover:text-neutral-100";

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
      {auth.status === "signed-in" && auth.session.access_token === "demo" && (
        <div className="border-b border-neutral-200 bg-neutral-100 px-4 py-1.5 text-center text-xs dark:border-neutral-800 dark:bg-neutral-900">
          Estás viendo la <strong>demo</strong>: un portfolio de ejemplo de solo lectura.{" "}
          <Link href="/registro/" onClick={() => void signOut()} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Crear mi cuenta
          </Link>{" "}
          ·{" "}
          <button type="button" onClick={() => void signOut()} className="font-medium hover:underline">
            Salir de la demo
          </button>
        </div>
      )}
      {/* Barra translúcida: el contenido se ve pasar por detrás al hacer scroll. */}
      <header className="sticky top-0 z-30 border-b border-neutral-200/70 bg-surface/80 backdrop-blur-xl backdrop-saturate-150 dark:border-neutral-800/70">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6 lg:gap-10">
            <Link href="/" aria-label="StonksView, ir al dashboard" className="flex items-center">
              <Logo className="text-base" />
            </Link>
            <nav aria-label="Principal" className="hidden items-center gap-1 text-sm md:flex">
              {SECTIONS.map(({ href, label }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`rounded-full px-3.5 py-2 font-medium ${
                      active
                        ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                        : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                    }`}
                  >
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="flex items-center gap-1.5 text-sm">
            <Link
              href="/cuenta/"
              className="mr-2 hidden max-w-56 truncate text-xs text-neutral-500 hover:text-neutral-900 hover:underline xl:inline dark:hover:text-neutral-100"
              title="Mi cuenta"
            >
              {email}
            </Link>
            <InstallButton className="mr-1 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:border-neutral-800 dark:hover:bg-neutral-900 dark:hover:text-neutral-100" />
            <ThemeToggle />
            <button type="button" onClick={() => void signOut()} aria-label="Cerrar sesión" title="Cerrar sesión" className={ICON_BUTTON}>
              <LogoutIcon width={17} height={17} />
            </button>
            <Link
              href="/tenencias/nueva/"
              aria-label="Nueva tenencia"
              className="ml-2 inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-700 px-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 sm:px-4"
            >
              <PlusIcon width={15} height={15} />
              <span className="hidden sm:inline">Nueva tenencia</span>
            </Link>
          </div>
        </div>
      </header>

      <nav
        data-mobile-nav
        aria-label="Principal (celular)"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200/70 bg-surface/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-neutral-800/70"
      >
        <ul className="grid grid-cols-5">
          {SECTIONS.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-1 pb-2 pt-2 text-[10.5px] ${
                    active ? "font-semibold text-neutral-900 dark:text-neutral-100" : "text-neutral-500"
                  }`}
                >
                  {/* El ícono activo va dentro de una pastilla, como en las apps nativas. */}
                  <span
                    className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${
                      active ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : ""
                    }`}
                  >
                    <Icon width={20} height={20} strokeWidth={active ? 2 : 1.6} />
                  </span>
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
      className={ICON_BUTTON}
    >
      <Icon width={17} height={17} />
    </button>
  );
}
