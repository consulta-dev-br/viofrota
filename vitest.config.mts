import { defineConfig } from "vitest/config";
import path from "node:path";

// Allure só quando ALLURE_REPORT=1 (npm run test:allure) — o gate normal
// (npm test / security:check) não gera artefato nem paga o custo do reporter.
const useAllure = process.env.ALLURE_REPORT === "1";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    reporters: useAllure
      ? ["default", ["allure-vitest/reporter", { resultsDir: "allure-results" }]]
      : ["default"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
});
