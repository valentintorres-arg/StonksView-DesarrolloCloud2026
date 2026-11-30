"use client";

// Barra superior de las pantallas privadas: marca, navegación, alta de
// tenencia (siempre visible, según la spec), tema, email y cierre de sesión.
// En el celular la navegación pasa a una barra fija abajo, con íconos.
//
// Todas las secciones son accesibles desde acá: las principales van a la
// vista y el resto en el menú "Más" (desplegable en la computadora, hoja que
// sube desde abajo en el celular).

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type SVGProps } from "react";
import {
  AccountIcon,
  AlertIcon,
  ChevronDownIcon,
  DashboardIcon,
  HistoryIcon,
  HoldingsIcon,
  IncomeIcon,
  Logo,
  LogoutIcon,
  MarketIcon,
  MoonIcon,
  MoreIcon,
  PlusIcon,
  PortfoliosIcon,
  RebalanceIcon,
  SimulationIcon,
  SunIcon,
  SystemIcon,
} from "@/components/icons";
import { InstallButton } from "@/components/pwa";
import { useAuth } from "@/lib/auth";
import { applyTheme, readTheme, subscribeTheme, type ThemeChoice } from "@/lib/theme";

type Section = { href: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> };

// A la vista en la barra de la computadora.
const PRIMARY: Section[] = [
  { href: "/", label: "Dashboard", icon: DashboardIcon },
  { href: "/tenencias/", label: "Tenencias", icon: HoldingsIcon },
  { href: "/mercado/", label: "Mercado", icon: MarketIcon },
  { href: "/alertas/", label: "Alertas", icon: AlertIcon },
  { href: "/historial/", label: "Historial", icon: HistoryIcon },
];

// En el menú "Más".
const MORE: Section[] = [
  { href: "/cobros/", label: "Cobros", icon: IncomeIcon },
  { href: "/rebalanceo/", label: "Rebalanceo", icon: RebalanceIcon },
  { href: "/simulacion/", label: "Simulación", icon: SimulationIcon },
  { href: "/portfolios/", label: "Portfolios", icon: PortfoliosIcon },
  { href: "/cuenta/", label: "Mi cuenta", icon: AccountIcon },
];

// En el celular entran cuatro abajo; el resto va a "Más".
const MOBILE_BAR = PRIMARY.slice(0, 4);
const MOBILE_MORE = [...PRIMARY.slice(4), ...MORE];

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
              {PRIMARY.map(({ href, label }) => {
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
              <MoreMenu active={MORE.some((m) => isActive(m.href))} isActive={isActive} />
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
          {MOBILE_BAR.map(({ href, label, icon: Icon }) => {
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
          <li>
            <MobileMore active={MOBILE_MORE.some((m) => isActive(m.href))} isActive={isActive} />
          </li>
        </ul>
      </nav>
    </>
  );
}

// Cierra al hacer click afuera o con Escape.
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

function MoreMenu({ active, isActive }: { active: boolean; isActive: (href: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="nav-more"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1 rounded-full px-3.5 py-2 font-medium ${
          active
            ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
            : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
        }`}
      >
        Más
        <ChevronDownIcon width={15} height={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul
          id="nav-more"
          className="animate-fade absolute left-0 top-full z-40 mt-2 w-56 rounded-xl border border-neutral-200 bg-surface p-1.5 shadow-lg dark:border-neutral-800"
        >
          {MORE.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                onClick={() => setOpen(false)}
                aria-current={isActive(href) ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                  isActive(href)
                    ? "bg-neutral-100 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100"
                    : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-900 dark:hover:text-neutral-100"
                }`}
              >
                <Icon width={18} height={18} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Celular: el botón "Más" abre una hoja desde abajo con el resto de las
// secciones, en una grilla de íconos grandes.
function MobileMore({ active, isActive }: { active: boolean; isActive: (href: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-more"
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full flex-col items-center gap-1 pb-2 pt-2 text-[10.5px] ${
          active || open ? "font-semibold text-neutral-900 dark:text-neutral-100" : "text-neutral-500"
        }`}
      >
        <span
          className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${
            active ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : ""
          }`}
        >
          <MoreIcon width={20} height={20} strokeWidth={active ? 2 : 1.6} />
        </span>
        <span>Más</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div aria-hidden className="animate-fade absolute inset-0 bg-black/30" />
          <div
            ref={ref}
            id="mobile-more"
            role="dialog"
            aria-label="Más secciones"
            className="sv-sheet absolute inset-x-0 bottom-0 rounded-t-2xl bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 shadow-lg"
          >
            <span aria-hidden className="mx-auto mb-4 block h-1 w-10 rounded-full bg-neutral-300 dark:bg-neutral-700" />
            <ul className="grid grid-cols-3 gap-2">
              {MOBILE_MORE.map(({ href, label, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => setOpen(false)}
                    aria-current={isActive(href) ? "page" : undefined}
                    className={`flex flex-col items-center gap-2 rounded-xl px-2 py-4 text-xs font-medium ${
                      isActive(href)
                        ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-neutral-100 text-neutral-700 dark:bg-neutral-900 dark:text-neutral-200"
                    }`}
                  >
                    <Icon width={22} height={22} />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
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
