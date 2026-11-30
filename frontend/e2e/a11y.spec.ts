import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Accesibilidad (issue #114): axe audita las pantallas principales con las
// reglas WCAG 2.1 A y AA. Corre en modo demo, como el resto de los E2E.

const PAGES = [
  { name: "login", path: "/login/", demo: false },
  { name: "estado", path: "/estado/", demo: false },
  { name: "dashboard", path: "/", demo: true },
  { name: "tenencias", path: "/tenencias/", demo: true },
  { name: "historial", path: "/historial/", demo: true },
  { name: "mercado", path: "/mercado/", demo: true },
  { name: "alertas", path: "/alertas/", demo: true },
  { name: "cobros", path: "/cobros/", demo: true },
  { name: "activo", path: "/activo/?simbolo=BTC&clase=crypto", demo: true },
  { name: "simulacion", path: "/simulacion/", demo: true },
  { name: "cuenta", path: "/cuenta/", demo: true },
  { name: "sedes", path: "/sedes/", demo: true },
  { name: "sede", path: "/sedes/?sede=Binance", demo: true },
  { name: "objetivo", path: "/objetivo/", demo: true },
];

async function enterDemo(page: Page) {
  await page.goto("/login/");
  await page.getByRole("link", { name: "Probar la demo sin cuenta" }).click();
  await expect(page.getByText("Estás viendo la")).toBeVisible();
}

for (const p of PAGES) {
  test(`accesibilidad: ${p.name}`, async ({ page }) => {
    if (p.demo) await enterDemo(page);
    await page.goto(p.path);
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const summary = results.violations.map(
      (v) => `${v.id} (${v.impact}): ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`,
    );
    expect(summary, summary.join("\n")).toEqual([]);
  });
}
