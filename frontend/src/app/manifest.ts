import type { MetadataRoute } from "next";

// Manifest de la PWA (issue #113): permite instalar StonksView como app en el
// celular o la computadora. Con `output: "export"` se genera como archivo
// estático (manifest.webmanifest).
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "StonksView",
    short_name: "StonksView",
    description: "Tu patrimonio consolidado de todas tus sedes, con alertas e insights.",
    lang: "es-AR",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0c0d0f",
    theme_color: "#0c0d0f",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
