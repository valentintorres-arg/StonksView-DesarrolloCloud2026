"use client";

import { ChooseNewPassword } from "@/components/password-recovery";

// Recuperar contraseña, paso 2 (issue #118). Sin RequireGuest: el link del
// email abre la app con una sesión de recuperación.
export default function ResetPage() {
  return <ChooseNewPassword />;
}
