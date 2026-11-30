"use client";

import { StatusPage } from "@/components/status-page";

// Página pública de estado (issue #101): no pide login.
export default function StatusRoute() {
  return <StatusPage />;
}
