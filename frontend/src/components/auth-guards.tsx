"use client";

// Rutas privadas y públicas. El export es estático, así que la protección
// pasa en el navegador: es UX, no seguridad. Lo que protege los datos es RLS
// en la base y el JWT que valida la API.

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Skeleton, Status } from "@/components/feedback";
import { useAuth } from "@/lib/auth";

// Mientras se resuelve la sesión: el esqueleto de la app (barra y pantalla).
function Loading() {
  return (
    <div className="flex min-h-screen flex-col" role="status">
      <span className="sr-only">Cargando…</span>
      <div aria-hidden className="h-14 border-b border-neutral-200 bg-surface dark:border-neutral-800">
        <div className="mx-auto flex h-full max-w-7xl items-center gap-6 px-4 sm:px-6">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="hidden h-4 w-64 md:block" />
          <Skeleton className="ml-auto h-8 w-8 rounded-full" />
        </div>
      </div>
      <Status variant="dashboard">Cargando…</Status>
    </div>
  );
}

// Solo con sesión; si no hay, manda a /login.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { auth } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "signed-out") router.replace("/login");
  }, [auth.status, router]);

  return auth.status === "signed-in" ? <>{children}</> : <Loading />;
}

// Solo sin sesión (login, registro); si ya hay, manda al inicio.
export function RequireGuest({ children }: { children: ReactNode }) {
  const { auth } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "signed-in") router.replace("/");
  }, [auth.status, router]);

  return auth.status === "signed-out" ? <>{children}</> : <Loading />;
}
