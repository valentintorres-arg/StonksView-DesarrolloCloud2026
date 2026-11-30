// Estados de carga y error compartidos por las pantallas privadas.
//
// La carga se muestra con skeletons (bloques grises con brillo) con la forma
// aproximada de lo que va a aparecer, en lugar de un texto "Cargando…". El
// texto queda para lectores de pantalla.

export function Skeleton({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`skeleton block ${className}`} />;
}

// Líneas de texto de ancho decreciente.
export function SkeletonText({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  const widths = ["w-full", "w-11/12", "w-4/5", "w-2/3", "w-1/2"];
  return (
    <span aria-hidden className={`block space-y-2 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-3.5 ${widths[i % widths.length]}`} />
      ))}
    </span>
  );
}

// Carga dentro de una tarjeta o bloque: el texto solo para lectores de
// pantalla y unas líneas de skeleton.
export function InlineLoading({ label, lines = 2, className = "mt-3" }: { label: string; lines?: number; className?: string }) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <SkeletonText lines={lines} />
    </div>
  );
}

function SkeletonTile() {
  return (
    <div aria-hidden className="rounded-lg border p-5">
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="mt-3 h-8 w-40" />
      <Skeleton className="mt-3 h-3 w-32" />
    </div>
  );
}

function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-hidden className="rounded-lg border p-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-3 py-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/5" />
          </div>
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export type StatusVariant = "page" | "dashboard" | "list" | "form" | "plain";

// Carga de una pantalla entera. `children` es el texto para lectores de
// pantalla; `variant` elige la forma del skeleton.
export function Status({ children, variant = "page" }: { children: React.ReactNode; variant?: StatusVariant }) {
  if (variant === "plain") {
    return (
      <p role="status" className="py-16 text-center text-sm text-neutral-500">
        {children}
      </p>
    );
  }
  return (
    <div role="status" className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      <span className="sr-only">{children}</span>
      <Skeleton className="h-8 w-56 sm:w-72" />
      <Skeleton className="mt-3 h-3.5 w-40" />
      {variant === "dashboard" && (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <SkeletonTile />
            <SkeletonTile />
            <SkeletonTile />
          </div>
          <div aria-hidden className="mt-6 rounded-lg border p-5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-5 h-48 w-full rounded-lg" />
          </div>
        </>
      )}
      {(variant === "list" || variant === "page") && (
        <div className="mt-8">
          <SkeletonRows rows={variant === "list" ? 6 : 4} />
        </div>
      )}
      {variant === "form" && (
        <div aria-hidden className="mt-8 max-w-xl space-y-5 rounded-lg border p-5">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-2 h-10 w-full" />
            </div>
          ))}
          <Skeleton className="h-10 w-32" />
        </div>
      )}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="mx-auto mt-16 max-w-md rounded-lg bg-red-50 px-5 py-4 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-300"
    >
      <p>{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 rounded-md bg-red-100 px-3 py-1.5 font-semibold hover:bg-red-200 dark:bg-red-900/40 dark:hover:bg-red-900/70"
      >
        Reintentar
      </button>
    </div>
  );
}
