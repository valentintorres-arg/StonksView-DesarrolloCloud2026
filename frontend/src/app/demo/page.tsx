"use client";

import { useEffect } from "react";
import { Status } from "@/components/feedback";
import { enterDemo } from "@/lib/demo";

// Entrada al modo demo (issue #102): activa el modo y recarga el dashboard
// para que la sesión y los datos de ejemplo se tomen desde el inicio.
export default function DemoPage() {
  useEffect(() => {
    enterDemo();
    window.location.replace("/");
  }, []);
  return <Status variant="dashboard">Abriendo la demo…</Status>;
}
