import { defineConfig } from "vitest/config";
// test-gpu/ holds Playwright (real browser) tests; Vitest runs src/ only.
export default defineConfig({ esbuild: { jsx: "automatic" }, test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"], include: ["src/**/*.test.{ts,tsx}"] } });
