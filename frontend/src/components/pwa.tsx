"use client";

// PWA (issue #113): registra el service worker en todas las pantallas (antes
// solo se registraba al activar las notificaciones) y ofrece instalar la app
// cuando el navegador lo permite (evento beforeinstallprompt).

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);
  return null;
}

export function InstallButton({ className = "" }: { className?: string }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!prompt) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await prompt.prompt();
        await prompt.userChoice;
        setPrompt(null);
      }}
      className={className}
    >
      Instalar app
    </button>
  );
}

// ---------- Pantalla de carga ----------
//
// Al abrir la app instalada (PWA), sobre todo en el celular, se ve el logo
// sobre el fondo de la app mientras arranca, en lugar de una pantalla en
// blanco o el skeleton apareciendo de golpe. El HTML de la pantalla viene en
// el export estático (se ve antes de que cargue el JS) y solo se muestra en
// modo app instalada (display-mode: standalone); en el navegador, globals.css
// la oculta. Cuando se sabe si hay sesión, se desvanece.

const SPLASH_MIN_MS = 500;

export function SplashScreen() {
  return (
    <div id="sv-splash" aria-hidden>
      <div className="sv-splash-inner">
        <svg viewBox="0 0 16 16" width="56" height="56" className="sv-splash-logo">
          <rect x="1" y="9" width="3.5" height="6" fill="currentColor" opacity="0.45" />
          <rect x="6.25" y="5.5" width="3.5" height="9.5" fill="currentColor" opacity="0.7" />
          <rect x="11.5" y="1" width="3.5" height="14" fill="currentColor" />
        </svg>
        <p className="sv-splash-name">
          <span>Stonks</span>View
        </p>
        <span className="sv-splash-bar" />
      </div>
    </div>
  );
}

// Dentro de AuthProvider: saca la pantalla de carga cuando la sesión ya se
// resolvió (con o sin usuario), con un mínimo para que no sea un parpadeo.
export function DismissSplash() {
  const { auth } = useAuth();
  const resolved = auth.status !== "loading";
  useEffect(() => {
    if (!resolved) return;
    const elapsed = performance.now();
    const timer = setTimeout(
      () => document.documentElement.classList.add("sv-ready"),
      Math.max(0, SPLASH_MIN_MS - elapsed),
    );
    return () => clearTimeout(timer);
  }, [resolved]);
  return null;
}
