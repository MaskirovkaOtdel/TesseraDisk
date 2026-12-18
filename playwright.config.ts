import { defineConfig } from "@playwright/test";

// E2E tests run against the production build served by `vite preview`.
// Build first (`npm run build`), then `npm run test:e2e`. The Tauri IPC
// layer is mocked in the browser (see e2e/views.spec.ts), so no desktop
// shell is needed.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:4173",
  },
  webServer: {
    command: "npm run preview -- --port 4173",
    url: "http://localhost:4173",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
