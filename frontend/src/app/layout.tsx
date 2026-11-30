import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { DismissSplash, RegisterServiceWorker, SplashScreen } from "@/components/pwa";
import { AuthProvider } from "@/lib/auth";
import { PREFERENCES_SCRIPT } from "@/lib/preferences";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "StonksView",
  description: "Consolidación patrimonial multi-sede con insights de IA",
  // PWA (issue #113): ícono de la app y del navegador.
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, title: "StonksView", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0d0f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: THEME_SCRIPT y PREFERENCES_SCRIPT agregan la
    // clase .dark y los atributos de paleta y letra antes de que React hidrate.
    <html lang="es" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `${THEME_SCRIPT};${PREFERENCES_SCRIPT}` }} />
      </head>
      <body className="min-h-full flex flex-col overflow-x-clip">
        <SplashScreen />
        <RegisterServiceWorker />
        <AuthProvider>
          <DismissSplash />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
