"use client";

// Carga de datos de la API con estados de carga y error, compartida por las
// pantallas privadas.

import { useEffect, useState } from "react";
import { ApiError } from "./api";

export type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: T };

// Cache de lo ya cargado (stale-while-revalidate): al volver a una pantalla
// se muestra al instante lo último que se trajo, sin skeleton, y se refresca
// por detrás. Vive en memoria y en sessionStorage (dura lo que la pestaña o
// la app abierta) y se borra al cerrar sesión. La clave sale del fetcher y
// de sus dependencias (por ejemplo, el id del portfolio).
const STORAGE_KEY = "stonksview-load-cache";
const memory = new Map<string, unknown>();
let restored = false;

function restore() {
  if (restored || typeof window === "undefined") return;
  restored = true;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, unknown>)) memory.set(k, v);
  } catch {
    // Cache ilegible o sin sessionStorage: se arranca vacío.
  }
}

function persist() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(memory)));
  } catch {
    // Sin espacio o sin sessionStorage: queda solo en memoria.
  }
}

export function clearLoadCache() {
  memory.clear();
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nada que borrar.
  }
}

function cacheKey(fetcher: () => unknown, deps: unknown[]): string {
  const text = `${fetcher.toString()}|${JSON.stringify(deps)}`;
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return String(hash >>> 0);
}

// Carga `fetcher` al montar y cada vez que cambia `deps` o se llama a
// `reload`. Si ya había datos en el cache, arranca con ellos y los refresca
// por detrás; un error al refrescar no tapa los datos que ya se ven.
export function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[]) {
  const key = cacheKey(fetcher, deps);
  const [result, setResult] = useState<Load<T>>(() => {
    restore();
    return memory.has(key) ? { state: "ready", data: memory.get(key) as T } : { state: "loading" };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetcher().then(
      (data) => {
        memory.set(key, data);
        persist();
        if (active) setResult({ state: "ready", data });
      },
      (error) => {
        if (!active) return;
        setResult((prev) => (prev.state === "ready" && memory.has(key) ? prev : { state: "error", message: errorMessage(error) }));
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);

  const reload = () => {
    setResult({ state: "loading" });
    setAttempt((n) => n + 1);
  };
  return [result, setResult, reload] as const;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) {
    return "No se pudo conectar con la API. En desarrollo, corré `npm run dev` en backend/.";
  }
  return error instanceof Error ? error.message : "Ocurrió un error inesperado.";
}
