import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  server: { host: "0.0.0.0", port: 4143, strictPort: true, allowedHosts: [".ts.net"] },
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  test: { include: ["test/**/*.test.ts"], testTimeout: 60000 },
});
