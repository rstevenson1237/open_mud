import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

/** Tests the built site in a folder, as GitHub Pages serves it. */
export default defineConfig({
  testDir: "tests/browser",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://localhost:${PORT}/open_mud/` },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --base=/open_mud/ --port=${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
  },
});
