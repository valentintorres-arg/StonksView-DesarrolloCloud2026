"use client";

import { RequireGuest } from "@/components/auth-guards";
import { RequestReset } from "@/components/password-recovery";

// Recuperar contraseña, paso 1 (issue #118).
export default function RecoverPage() {
  return (
    <RequireGuest>
      <RequestReset />
    </RequireGuest>
  );
}
