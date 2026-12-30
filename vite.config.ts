import { defineConfig } from "vitest/config";

/** Other names this machine may be opened by, with commas between them. */
const hosts = process.env.DEV_HOSTS?.split(",") ?? [];

export default defineConfig({
  base: "./",
  // the rooms: `npm run rooms`
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", ws: true } }, host: "0.0.0.0", port: 4143, strictPort: true, allowedHosts: [".ts.net", ...hosts] },
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  test: { include: ["test/**/*.test.ts"], testTimeout: 60000 },
});
