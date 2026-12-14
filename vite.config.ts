import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: "web",
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "development-react-refresh",
      apply: "serve",
      transformIndexHtml(html) {
        return html.replace(
          "script-src 'self'",
          "script-src 'self' 'unsafe-inline'",
        );
      },
    },
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./web/src", import.meta.url)) },
  },
  server: {
    host: "127.0.0.1",
    cors: false,
    proxy: process.env.OMNIWAVE_DEV_API
      ? {
          "/api": {
            target: process.env.OMNIWAVE_DEV_API,
            changeOrigin: true,
          },
        }
      : undefined,
  },
  build: {
    outDir: "../web-dist",
    emptyOutDir: true,
    target: "es2022",
    assetsInlineLimit: 0,
  },
  test: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    environment: "jsdom",
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
