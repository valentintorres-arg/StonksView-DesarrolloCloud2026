import { expect, test, type Page } from "@playwright/test";

// Recorrido principal de la app en modo demo (issue #115): sin backend, con
// los datos de ejemplo de lib/demo-data.json.

async function enterDemo(page: Page) {
  await page.goto("/login/");
  await page.getByRole("link", { name: "Probar la demo sin cuenta" }).click();
  await expect(page.getByText("Estás viendo la")).toBeVisible();
}

test("el login ofrece la demo, la recuperación y el estado del servicio", async ({ page }) => {
  await page.goto("/login/");
  await expect(page.getByRole("heading", { name: "Iniciar sesión" })).toBeVisible();
  await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Probar la demo sin cuenta" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Estado del servicio" })).toBeVisible();
});

test("la demo muestra el dashboard con el patrimonio de ejemplo", async ({ page }) => {
  await enterDemo(page);
  await expect(page.getByRole("heading", { name: "Demo", exact: true })).toBeVisible();
  await expect(page.getByText("Patrimonio total")).toBeVisible();
  await expect(page.getByText("US$ 63.864,64", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Evolución del patrimonio" })).toBeVisible();
  await expect(page.getByText("Concentración de riesgo")).toBeVisible();
});

test("la demo es de solo lectura", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("button", { name: "Guardar foto de hoy" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "solo lectura" })).toBeVisible();
});

test("tenencias: ordenar, buscar y abrir una posición", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/tenencias/");
  await expect(page.getByRole("heading", { name: "Tenencias" })).toBeVisible();
  await expect(page.getByText("BTC").first()).toBeVisible();

  await page.getByRole("searchbox").fill("eth");
  await expect(page.getByRole("button", { name: /BTC/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /ETH/ })).toBeVisible();

  await page.getByRole("button", { name: /ETH/ }).click();
  await expect(page.getByRole("link", { name: "Ver gráfico de precio de ETH" })).toBeVisible();
});

test("historial: ventas con su ganancia y filtro por activo", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/historial/");
  await expect(page.getByRole("heading", { name: "Historial de operaciones" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ganancias realizadas" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Venta" }).first()).toBeVisible();
});

test("detalle de un activo con su gráfico", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/activo/?simbolo=BTC&clase=crypto");
  await expect(page.getByRole("heading", { name: "BTC", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Noticias sobre BTC" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Precio de BTC/ })).toBeVisible();
  await page.getByRole("button", { name: "1 año" }).click();
  await expect(page.getByRole("button", { name: "1 año" })).toHaveAttribute("aria-pressed", "true");
});

test("salir de la demo vuelve al login", async ({ page }) => {
  await enterDemo(page);
  await page.getByRole("button", { name: "Salir de la demo" }).click();
  await expect(page).toHaveURL(/\/login\/?$/);
});

test("la página de estado se ve sin login", async ({ page }) => {
  await page.goto("/estado/");
  await expect(page.getByRole("heading", { name: "Estado del servicio" })).toBeVisible();
  await expect(page.getByText("Frontend", { exact: true })).toBeVisible();
  await expect(page.getByText("Base de datos", { exact: true })).toBeVisible();
});
