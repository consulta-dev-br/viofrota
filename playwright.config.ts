import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 60_000 },
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node e2e/mock-services.mjs",
      url: "http://127.0.0.1:4026/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "npm run dev -- -p 3100 -H 127.0.0.1",
      url: "http://127.0.0.1:3100/api/health",
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        DATA_DIR: "./.e2e-data",
        VIO_API_URL: "http://127.0.0.1:4010",
        VIO_API_KEY: "cvio_e2e_test_key",
        SESSION_SECRET: "e2e-session-secret-1234567890",
        OTP_HASH_SECRET: "e2e-otp-secret-1234567890",
        DATA_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: "4025",
        SMTP_FROM: "viofrota-e2e <e2e@localhost>",
        // E2E sempre via SMTP mock (nunca Hyvor real), mesmo com .env.local populado:
        HYVOR_RELAY_API_KEY: "",
        APP_ORIGIN: "http://127.0.0.1:3100",
      },
    },
  ],
});
