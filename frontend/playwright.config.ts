import { defineConfig, devices } from "@playwright/test";

// Tests end to end (issue #115). Corren contra el build estático (`out/`) en
// modo demo: no necesitan la API, Supabase ni secretos, así que funcionan
// igual en el CI y en cualquier máquina. Antes de correrlos: `pnpm build`.
const PORT = 4173;

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `pnpm exec serve out -l ${PORT} --no-clipboard`,
    url: `http://localhost:${PORT}/login/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
