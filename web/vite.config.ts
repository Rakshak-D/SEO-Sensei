import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const webOrigin = "localhost:5173";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "localhost",
    proxy: {
      // Stand in for Caddy during local work. The API keeps its HTTPS, host,
      // origin, session and CSRF checks; scripts/dev.mjs trusts only loopback.
      "/api": {
        target: "http://127.0.0.1:8000",
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyRequest, request) => {
            proxyRequest.setHeader("Host", webOrigin);
            proxyRequest.setHeader("X-Forwarded-Host", webOrigin);
            proxyRequest.setHeader("X-Forwarded-Proto", "https");
            if (request.headers.origin === `http://${webOrigin}`) {
              proxyRequest.setHeader("Origin", `https://${webOrigin}`);
            }
          });
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    clearMocks: true,
  },
});
