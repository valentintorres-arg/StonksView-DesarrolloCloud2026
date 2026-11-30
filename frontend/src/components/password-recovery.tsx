"use client";

// Recuperar contraseña (issue #118) con Supabase Auth:
// 1. /recuperar/: se pide el email y Supabase manda un link.
// 2. /restablecer/: el link abre la app con una sesión de recuperación
//    (supabase-js la toma de la URL) y se elige la contraseña nueva.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { z } from "zod";
import { Logo } from "@/components/icons";
import { authErrorMessage, useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";

const INPUT =
  "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20 dark:border-neutral-700";
const BUTTON =
  "w-full rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60";

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-lg border border-neutral-200 p-8 dark:border-neutral-800">
        <Logo className="text-base" />
        <h1 className="mt-6 text-2xl font-bold">{title}</h1>
        <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>
        {children}
      </div>
    </main>
  );
}

export function RequestReset() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!z.email().safeParse(email.trim()).success) return setError("Ingresá un email válido.");
    setPending(true);
    setError(null);
    const { error: authError } = await getSupabase().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/restablecer/`,
    });
    setPending(false);
    // Por seguridad no se dice si el email existe: el mensaje es el mismo.
    if (authError && /rate limit|over_/i.test(`${authError.code} ${authError.message}`)) return setError(authErrorMessage(authError));
    setSent(true);
  }

  return (
    <Card title="Recuperar contraseña" subtitle="Te mandamos un link para elegir una nueva.">
      {sent ? (
        <p role="status" className="mt-6 rounded-md border border-neutral-200 px-3 py-2 text-sm dark:border-neutral-800">
          Si hay una cuenta con <strong>{email.trim()}</strong>, te llega un email con el link. Revisá también el spam.
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(error)}
              className={INPUT}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <button type="submit" disabled={pending} className={BUTTON}>
            {pending ? "Enviando…" : "Enviar link"}
          </button>
        </form>
      )}
      <p className="mt-6 text-sm text-neutral-500">
        <Link href="/login/" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Volver a iniciar sesión
        </Link>
      </p>
    </Card>
  );
}

export function ChooseNewPassword() {
  const router = useRouter();
  const { auth } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (auth.status === "loading") {
    return (
      <Card title="Elegí tu contraseña nueva" subtitle="Verificando el link…">
        <span />
      </Card>
    );
  }
  if (auth.status === "signed-out") {
    return (
      <Card title="El link no es válido" subtitle="Puede haber vencido o ya se usó.">
        <Link href="/recuperar/" className="mt-6 inline-block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Pedir un link nuevo
        </Link>
      </Card>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) return setError("La contraseña tiene que tener al menos 8 caracteres.");
    if (password !== confirm) return setError("Las contraseñas no coinciden.");
    setPending(true);
    setError(null);
    const { error: authError } = await getSupabase().auth.updateUser({ password });
    setPending(false);
    if (authError) return setError(authErrorMessage(authError));
    router.replace("/?contrasena=1");
  }

  return (
    <Card title="Elegí tu contraseña nueva" subtitle={`Para ${auth.session.user.email ?? "tu cuenta"}.`}>
      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        <div>
          <label htmlFor="password" className="block text-sm font-medium">
            Contraseña nueva
          </label>
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="confirm" className="block text-sm font-medium">
            Repetila
          </label>
          <input
            id="confirm"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className={INPUT}
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {error}
          </p>
        )}
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Guardando…" : "Guardar contraseña"}
        </button>
      </form>
    </Card>
  );
}
